alter table public.listings add column trade_expiry_archived_at timestamptz;
create index listings_due_trade_archive on public.listings (trade_expires_at)
  where listing_type = 'trade' and status = 'active';

create function plata_private.archive_expired_trade_listings()
returns void language sql set search_path = '' as $$
  with due as (
    select id from public.listings
    where listing_type = 'trade' and status = 'active' and trade_expires_at <= statement_timestamp()
    order by trade_expires_at, id
    limit 200 for update skip locked
  ), archived as (
    update public.listings listing
    set status = 'archived', trade_expiry_archived_at = statement_timestamp()
    from due where listing.id = due.id
    returning listing.id, listing.owner_id
  )
  insert into public.notification_outbox (recipient_id, event_type, entity_id)
  select owner_id, 'listing_trade_expired', id from archived
  on conflict do nothing;
$$;

revoke execute on function plata_private.archive_expired_trade_listings() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.accept_trade_offer(p_offer uuid, p_revision integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.trade_offers; c public.conversations; rev public.trade_offer_revisions;
begin
 select * into o from public.trade_offers where id=p_offer for update;
 select * into c from public.conversations where id=o.conversation_id;
 if auth.uid() is null or c.id is null or auth.uid() not in(c.owner_id,c.initiator_id) then raise exception 'Offer not available'; end if;
 select * into rev from public.trade_offer_revisions where offer_id=o.id order by revision desc limit 1;
 if rev.revision is distinct from p_revision or rev.author_id=auth.uid() then raise exception 'Review current offer terms'; end if;
 if o.status='accepted' then return; end if;
 perform 1 from public.listings where id in(o.requested_id,o.offered_id) order by id for update;
 if o.status <> 'pending' or clock_timestamp()>=o.response_deadline then raise exception 'Offer is no longer open'; end if;
 if (select count(*) from public.listings where id in(o.requested_id,o.offered_id) and (
   status='active' or (
     status='archived' and trade_expiry_archived_at is not null and delete_at is null
     and o.created_at < trade_expires_at
   )
 ))<>2 then raise exception 'A device is no longer available'; end if;
 update public.listings set status='reserved' where id in(o.requested_id,o.offered_id);
 update public.trade_offers set status='accepted',accepted_at=clock_timestamp() where id=o.id;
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
      archived_listing.title as listing_title,
      coalesce(nullif(btrim(regexp_replace(sender.display_name, '[[:cntrl:]]+', ' ', 'g')), ''), 'A Plata member') as sender_name
    from public.notification_outbox q
    left join auth.users u on u.id=q.recipient_id and u.email_confirmed_at is not null
    left join public.trade_offers o on o.id=q.entity_id
    left join public.buy_offers b on b.id=q.entity_id
    left join public.listings archived_listing on archived_listing.id=q.entity_id
      and archived_listing.owner_id=q.recipient_id and q.event_type='listing_trade_expired'
    left join public.conversations c on c.id=o.conversation_id and q.event_type='trade_offer_placed'
    left join public.profiles sender on sender.id=case q.event_type
      when 'trade_offer_placed' then c.initiator_id
      when 'buy_offer_placed' then b.buyer_id
    end
    where q.sent_at is null and q.failed_at is null and q.next_attempt_at<=now()
      and q.event_type in ('listing_trade_expired','trade_offer_placed','trade_accepted','trade_declined','trade_completed',
        'trade_cancelled','trade_confirm_receipt_reminder','buy_offer_placed','buy_offer_selected','buy_order_remove_listing')
    order by q.next_attempt_at,q.id limit 5 for update of q skip locked
  loop
    if job.email is null
        or (job.event_type='listing_trade_expired' and job.listing_title is null)
        or (job.event_type<>'listing_trade_expired' and job.conversation_id is null)
        or (job.event_type='trade_confirm_receipt_reminder' and job.trade_status<>'accepted') then
      update public.notification_outbox set failed_at=now(), delivery_error='recipient_or_trade_unavailable'
        where id=job.id;
      continue;
    end if;

    subject := case job.event_type
      when 'listing_trade_expired' then 'Your trade listing was archived'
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
    if job.event_type='listing_trade_expired' then
      link := 'https://getplata.store/profile?tab=archived';
    else
      link := 'https://getplata.store/chat?conversation='||job.conversation_id
        ||case when job.event_type like 'trade_%' then '&offer='||job.entity_id else '' end;
    end if;

    if job.event_type='listing_trade_expired' then
      message_body := 'The trade period for “'
        || regexp_replace(job.listing_title, '[[:cntrl:]]+', ' ', 'g')
        || '” ended. We archived the listing and removed it from the public marketplace.'
        || E'\n\nView your archived listings:\n'||link;
    else
      message_body := subject||'.'||case
      when job.event_type in ('buy_offer_placed','trade_offer_placed')
        then E'\nFrom: '||job.sender_name
      else ''
      end||E'\n\nOpen your Plata conversation:\n'||link;
    end if;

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

select cron.schedule('plata-archive-expired-trades', '* * * * *',
  'select plata_private.archive_expired_trade_listings()');
