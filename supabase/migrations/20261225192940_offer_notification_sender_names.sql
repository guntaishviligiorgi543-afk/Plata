-- Notify the recipient of a new trade offer and show the sender's public profile name.
CREATE OR REPLACE FUNCTION public.send_trade_offer(p_conversation uuid, p_offered uuid, p_cash bigint DEFAULT 0, p_payer uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.conversations; a public.listings; b public.listings; offer uuid; t timestamptz;
begin
 select * into c from public.conversations where id=p_conversation and initiator_id=auth.uid();
 if not found then raise exception 'Conversation not available'; end if;
 perform 1 from public.listings where id in (c.listing_id,p_offered) order by id for update;
 select * into a from public.listings where id=c.listing_id;
 select * into b from public.listings where id=p_offered;
 t:=clock_timestamp();
 if a.owner_id is distinct from c.owner_id or b.owner_id is distinct from c.initiator_id
 or a.status <> 'active' or b.status <> 'active'
 or a.listing_type not in ('trade','both') or a.trade_expires_at is null or a.trade_expires_at<=t then
 raise exception 'Listing not available for trade'; end if;
 if p_cash is null or p_cash<0 or (p_cash=0 and p_payer is not null) or
 (p_cash>0 and (p_payer is null or p_payer not in(c.owner_id,c.initiator_id))) then raise exception 'Invalid cash adjustment'; end if;
 if exists(select 1 from public.trade_offers where conversation_id=c.id and offered_id=b.id and status='pending' and response_deadline>t) then raise exception 'An offer is already open'; end if;
 insert into public.trade_offers(conversation_id,requested_id,offered_id,response_deadline)
 values(c.id,a.id,b.id,a.trade_expires_at+interval '24 hours') returning id into offer;
 insert into public.trade_offer_revisions(offer_id,revision,author_id,cash_payer_id,cash_tetri) values(offer,1,auth.uid(),p_payer,p_cash);
 insert into public.notification_outbox(recipient_id,event_type,entity_id)
 values(c.owner_id,'trade_offer_placed',offer) on conflict do nothing;
 return offer;
end $function$;

CREATE OR REPLACE FUNCTION plata_private.send_trade_notifications()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  api_key text;
  job record;
  subject text;
  message_body text;
  link text;
  response extensions.http_response;
  sent_count integer := 0;
  error_code text;
  retryable boolean;
begin
  select decrypted_secret into api_key from vault.decrypted_secrets
    where name='plata_trade_resend_api_key';
  if nullif(api_key,'') is null then return 0; end if;

  update public.notification_outbox set failed_at=now(), delivery_error='retry_window_elapsed'
    where sent_at is null and failed_at is null
      and first_attempt_at <= now()-interval '23 hours';

  perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS','2000');
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','5000');
  for job in
    select q.*, u.email, coalesce(o.conversation_id, b.conversation_id) as conversation_id,
      o.status as trade_status,
      coalesce(nullif(btrim(regexp_replace(sender.display_name, '[[:cntrl:]]+', ' ', 'g')), ''), 'A Plata member') as sender_name
    from public.notification_outbox q
    left join auth.users u on u.id=q.recipient_id and u.email_confirmed_at is not null
    left join public.trade_offers o on o.id=q.entity_id
    left join public.buy_offers b on b.id=q.entity_id
    left join public.conversations c on c.id=o.conversation_id and q.event_type='trade_offer_placed'
    left join public.profiles sender on sender.id=case q.event_type
      when 'trade_offer_placed' then c.initiator_id
      when 'buy_offer_placed' then b.buyer_id
    end
    where q.sent_at is null and q.failed_at is null and q.next_attempt_at<=now()
      and q.event_type in ('trade_offer_placed','trade_accepted','trade_declined','trade_completed',
        'trade_cancelled','trade_confirm_receipt_reminder','buy_offer_placed','buy_offer_selected','buy_order_remove_listing')
    order by q.next_attempt_at,q.id limit 5 for update of q skip locked
  loop
    if job.email is null or job.conversation_id is null
        or (job.event_type='trade_confirm_receipt_reminder' and job.trade_status<>'accepted') then
      update public.notification_outbox set failed_at=now(), delivery_error='recipient_or_trade_unavailable'
        where id=job.id;
      continue;
    end if;

    subject := case job.event_type
      when 'trade_offer_placed' then 'You received a trade offer'
      when 'trade_accepted' then 'Your trade offer was accepted'
      when 'trade_declined' then 'Your trade offer was declined'
      when 'trade_completed' then 'Your trade is complete'
      when 'trade_cancelled' then 'Your trade was cancelled'
      when 'buy_offer_placed' then 'You received a buy order'
      when 'buy_offer_selected' then 'Your buy order was selected'
      when 'buy_order_remove_listing' then 'Item received. Your listing expires in 12 hours'
      else 'Confirm receipt of your device'
    end;
    link := 'https://getplata.store/chat?conversation='||job.conversation_id||case when job.event_type like 'trade_%' then '&offer='||job.entity_id else '' end;

    message_body := subject||'.'||case
      when job.event_type in ('buy_offer_placed','trade_offer_placed')
        then E'\nFrom: '||job.sender_name
      else ''
    end||E'\n\nOpen your Plata conversation:\n'||link;

    begin
      select * into response from extensions.http((
        'POST','https://api.resend.com/emails',
        array[extensions.http_header('Authorization','Bearer '||api_key),
          extensions.http_header('Idempotency-Key','plata-trade/'||job.id)],
        'application/json',
        jsonb_build_object('from','Plata <notifications@getplata.store>','to',array[job.email],
          'subject',subject,'text',message_body)::text
      )::extensions.http_request);

      if response.status between 200 and 299 then
        update public.notification_outbox set sent_at=now(), attempt_count=attempt_count+1,
          first_attempt_at=coalesce(first_attempt_at,now()), delivery_error=null where id=job.id;
        sent_count := sent_count+1;
        continue;
      end if;
      error_code := 'resend_http_'||response.status;
      retryable := response.status in (408,429) or response.status>=500
        or (response.status=409 and response.content like '%concurrent_idempotent_requests%');
    exception when others then
      error_code := 'resend_request_failed';
      retryable := true;
    end;

    update public.notification_outbox set attempt_count=attempt_count+1,
      first_attempt_at=coalesce(first_attempt_at,now()), delivery_error=error_code,
      next_attempt_at=now()+make_interval(mins=>least(60, 2 ^ least(attempt_count,6)::integer)::integer),
      failed_at=case when not retryable then now() end
    where id=job.id;
  end loop;
  perform extensions.http_reset_curlopt();
  return sent_count;
end $function$;
