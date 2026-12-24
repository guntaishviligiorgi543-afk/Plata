create extension if not exists http with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

alter table public.notification_outbox
  add column attempt_count integer not null default 0,
  add column first_attempt_at timestamptz,
  add column next_attempt_at timestamptz not null default now(),
  add column failed_at timestamptz,
  add column delivery_error text;

create index notification_outbox_pending
  on public.notification_outbox(next_attempt_at,id)
  where sent_at is null and failed_at is null;

create or replace function public.enqueue_trade_notification()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  c public.conversations;
  author uuid;
begin
  if tg_table_name='trade_confirmations' then
    select cv.* into c from public.trade_offers o
      join public.conversations cv on cv.id=o.conversation_id where o.id=new.offer_id;
    if (select count(*) from public.trade_confirmations where offer_id=new.offer_id)=1 then
      insert into public.notification_outbox(recipient_id,event_type,entity_id)
      values(case when new.user_id=c.owner_id then c.initiator_id else c.owner_id end,
        'trade_confirm_receipt_reminder',new.offer_id) on conflict do nothing;
    end if;
  elsif new.status is distinct from old.status then
    if new.status='declined' then
      select author_id into author from public.trade_offer_revisions
        where offer_id=new.id order by revision desc limit 1;
      if author is not null then
        insert into public.notification_outbox(recipient_id,event_type,entity_id)
        values(author,'trade_declined',new.id) on conflict do nothing;
      end if;
    elsif new.status in ('accepted','completed','cancelled') then
      select * into c from public.conversations where id=new.conversation_id;
      insert into public.notification_outbox(recipient_id,event_type,entity_id)
      values(c.owner_id,'trade_'||new.status,new.id),
            (c.initiator_id,'trade_'||new.status,new.id) on conflict do nothing;
      if new.status in ('completed','cancelled') then
        update public.notification_outbox set failed_at=now(), delivery_error='reminder_no_longer_needed'
        where entity_id=new.id and event_type='trade_confirm_receipt_reminder'
          and sent_at is null and failed_at is null;
      end if;
    end if;
  end if;
  return new;
end $$;

create function plata_private.send_trade_notifications()
returns integer language plpgsql set search_path='' as $$
declare
  api_key text;
  job record;
  subject text;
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
    select q.*, u.email, o.conversation_id, o.status as trade_status
    from public.notification_outbox q
    left join auth.users u on u.id=q.recipient_id and u.email_confirmed_at is not null
    left join public.trade_offers o on o.id=q.entity_id
    where q.sent_at is null and q.failed_at is null and q.next_attempt_at<=now()
      and q.event_type in ('trade_accepted','trade_declined','trade_completed',
        'trade_cancelled','trade_confirm_receipt_reminder')
    order by q.next_attempt_at,q.id limit 5 for update of q skip locked
  loop
    if job.email is null or job.conversation_id is null
        or (job.event_type='trade_confirm_receipt_reminder' and job.trade_status<>'accepted') then
      update public.notification_outbox set failed_at=now(), delivery_error='recipient_or_trade_unavailable'
        where id=job.id;
      continue;
    end if;

    subject := case job.event_type
      when 'trade_accepted' then 'Your trade offer was accepted'
      when 'trade_declined' then 'Your trade offer was declined'
      when 'trade_completed' then 'Your trade is complete'
      when 'trade_cancelled' then 'Your trade was cancelled'
      else 'Confirm receipt of your device'
    end;
    link := 'https://getplata.store/chat?conversation='||job.conversation_id||'&offer='||job.entity_id;

    begin
      select * into response from extensions.http((
        'POST','https://api.resend.com/emails',
        array[extensions.http_header('Authorization','Bearer '||api_key),
          extensions.http_header('Idempotency-Key','plata-trade/'||job.id)],
        'application/json',
        jsonb_build_object('from','Plata <notifications@getplata.store>','to',array[job.email],
          'subject',subject,'text',subject||E'.\n\nOpen your Plata conversation:\n'||link)::text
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
end $$;

revoke all on function plata_private.send_trade_notifications() from public,anon,authenticated,service_role;

select cron.schedule('plata-trade-email','* * * * *',
  'select plata_private.send_trade_notifications()');
