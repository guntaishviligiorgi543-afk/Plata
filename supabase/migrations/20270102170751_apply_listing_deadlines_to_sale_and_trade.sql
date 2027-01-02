-- Existing live sale listings start with the longest available period.
alter table public.listings drop constraint listings_check2;

update public.listings
set trade_duration_days = 30, trade_expires_at = statement_timestamp() + interval '720 hours'
where listing_type = 'sale' and trade_expires_at is null and status in ('active', 'reserved');

alter table public.listings add constraint listings_sale_has_no_wanted_device
check (listing_type <> 'sale' or wanted_device is null);

alter table public.listings add constraint listings_live_have_deadline
check (status not in ('active', 'reserved')
  or (trade_duration_days is not null and trade_expires_at is not null));

alter policy listings_read on public.listings using (
  owner_id = (select auth.uid())
  or (status = 'active' and trade_expires_at > now())
);

create index listings_due_archive on public.listings (trade_expires_at, id)
where status = 'active';
drop index public.listings_due_trade_archive;

CREATE OR REPLACE FUNCTION public.publish_listing(p_listing_id uuid)
 RETURNS listings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.listings; t timestamptz;
begin
 select * into v from public.listings where id = p_listing_id and owner_id = auth.uid() for update;
 if not found then raise exception 'Listing not found' using errcode='P0002'; end if;
 if v.status = 'active' then return v; end if;
 if v.status <> 'draft' then raise exception 'Only drafts can be published'; end if;
 if length(btrim(v.description)) = 0 then raise exception 'Add a description'; end if;
 if (select count(*) from public.listing_images i join storage.objects o
   on o.bucket_id = 'listing-images' and o.name = i.object_path where i.listing_id = v.id) < 2
   then raise exception 'Upload at least two photos'; end if;
 if v.trade_duration_days is null then raise exception 'Choose a listing duration before publishing.'; end if;
 t := clock_timestamp();
 update public.listings set status='active', published_at=t,
   trade_expires_at=t + v.trade_duration_days * interval '24 hours'
 where id=v.id returning * into v;
 return v;
end $function$;

CREATE OR REPLACE FUNCTION plata_private.archive_expired_trade_listings()
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  with due as (
    select id from public.listings
    where status = 'active' and trade_expires_at <= statement_timestamp()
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
$function$;

CREATE OR REPLACE FUNCTION plata_private.place_buy_offer(p_listing uuid, p_price bigint, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  item public.listings;
  conversation uuid;
  offer public.buy_offers;
begin
  if actor is null or plata_private.registration_pending() then
    raise insufficient_privilege using message = 'Complete registration to send a buy order.';
  end if;
  if p_price is null or p_price not between 1 and 1000000000 or char_length(coalesce(p_note,'')) > 500 then
    raise exception 'Enter a valid offer price and a note of up to 500 characters.';
  end if;
  select * into item from public.listings where id = p_listing for update;
  if not found or item.status <> 'active' or item.listing_type not in ('sale','both') or item.owner_id = actor
    or item.trade_expires_at <= clock_timestamp() then
    raise exception 'This listing is unavailable for a buy order.';
  end if;

  select * into offer from public.buy_offers where listing_id = item.id and buyer_id = actor;
  if found then return offer.conversation_id; end if;

  insert into public.conversations(listing_id,initiator_id,owner_id)
  values(item.id,actor,item.owner_id) on conflict (listing_id,initiator_id) do nothing
  returning id into conversation;
  if conversation is null then
    select id into strict conversation from public.conversations where listing_id=item.id and initiator_id=actor;
  end if;
  insert into public.buy_offers(listing_id,conversation_id,buyer_id,seller_id,price_tetri,note)
  values(item.id,conversation,actor,item.owner_id,p_price,btrim(coalesce(p_note,''))) returning * into offer;
  insert into public.buy_offer_prices(listing_id,last_price_tetri) values(item.id,p_price)
  on conflict (listing_id) do update set last_price_tetri=excluded.last_price_tetri;
  insert into public.messages(conversation_id,sender_id,body)
  values(conversation,actor,'Buy order · ' || trim(to_char(p_price / 100.0, '999999990.00')) || ' GEL');
  insert into public.notification_outbox(recipient_id,event_type,entity_id)
  values(item.owner_id,'buy_offer_placed',offer.id) on conflict do nothing;
  return conversation;
end $function$;

CREATE OR REPLACE FUNCTION plata_private.act_on_buy_offer(p_offer uuid, p_action text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  offer public.buy_offers;
  item public.listings;
  order_key uuid;
  acted_at timestamptz;
begin
  if actor is null or plata_private.registration_pending() then
    raise insufficient_privilege using message = 'Complete registration to manage this order.';
  end if;
  select * into offer from public.buy_offers where id=p_offer and actor in (buyer_id,seller_id);
  if not found then raise insufficient_privilege using message = 'Buy order unavailable.'; end if;

  select * into item from public.listings where id=offer.listing_id for update;
  select * into strict offer from public.buy_offers where id=p_offer for update;
  if p_action='select' and actor=offer.seller_id then
    if offer.status='selected' then return; end if;
    acted_at := clock_timestamp();
    if offer.status <> 'pending'
      or not (item.status = 'active' or (
        item.status = 'archived' and item.trade_expiry_archived_at is not null
        and item.delete_at is null
      ))
      or (item.trade_expires_at is not null and (
        offer.created_at > item.trade_expires_at
        or acted_at >= item.trade_expires_at + interval '24 hours'
      ))
    then
      raise exception 'This listing is no longer available.';
    end if;
    insert into public.orders(buyer_id,seller_id,request_id,total_tetri)
    values(offer.buyer_id,offer.seller_id,offer.id,offer.price_tetri) returning id into order_key;
    insert into public.order_items(order_id,listing_id,title,price_tetri)
    values(order_key,item.id,item.title,offer.price_tetri);
    update public.listings set status='reserved' where id=item.id;
    update public.buy_offers set status='selected',order_id=order_key where id=offer.id;
    update public.buy_offers set status='declined' where listing_id=item.id and id<>offer.id and status='pending';
    insert into public.notification_outbox(recipient_id,event_type,entity_id)
    values(offer.buyer_id,'buy_offer_selected',offer.id) on conflict do nothing;
  elsif p_action='confirm_receipt' and actor=offer.buyer_id then
    if offer.status='completed' then return; end if;
    if offer.status<>'selected' then raise exception 'Select a buyer before confirming receipt.'; end if;
    perform plata_private.resolve_order_internal(offer.order_id,'confirm_receipt',null);
    update public.buy_offers set status='completed',remove_at=clock_timestamp()+interval '12 hours' where id=offer.id;
    insert into public.notification_outbox(recipient_id,event_type,entity_id)
    values(offer.seller_id,'buy_order_remove_listing',offer.id) on conflict do nothing;
  elsif p_action='remove_listing' and actor=offer.seller_id and offer.status='completed' then
    update public.listings set status='archived',delete_at=clock_timestamp()
    where id=item.id and status='sold';
    update public.buy_offers set remove_at=null where id=offer.id;
  else raise exception 'Buy order action unavailable.';
  end if;
end $function$;

CREATE OR REPLACE FUNCTION plata_private.manage_profile_listing(p_listing_id uuid, p_action text, p_title text, p_description text, p_price_tetri bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  item public.listings%rowtype;
  ts timestamptz;
begin
  if auth.uid() is null or plata_private.registration_pending() then
    raise insufficient_privilege using message = 'Complete registration to use Plata.';
  end if;
  select * into item from public.listings
    where id = p_listing_id and owner_id = auth.uid() for update;
  ts := clock_timestamp();
  if not found or item.status not in ('draft','active','archived')
    or item.delete_at <= ts then
    raise exception 'Listing is unavailable for this action' using errcode = '42501';
  end if;
  if exists (select 1 from public.trade_offers t
    where p_listing_id in (t.offered_id,t.requested_id)
      and (t.status = 'accepted' or (t.status = 'pending' and t.response_deadline > ts
        and p_action not in ('archive','restore')))) then
    raise exception 'Listing has an open trade offer';
  end if;
  case
    when p_action = 'delete' and item.status in ('active','archived') then
      update public.listings set status = 'archived', delete_at = ts where id = p_listing_id;
    when p_action = 'archive' and item.status = 'active' then
      if item.trade_expires_at <= ts then
        raise exception 'The listing deadline has passed. This listing cannot be archived.';
      end if;
      update public.listings set status = 'archived', delete_at = item.trade_expires_at
        where id = p_listing_id;
    when p_action = 'restore' and item.status = 'archived'
      and item.published_at is not null and (item.trade_expires_at is null or item.trade_expires_at > clock_timestamp()) then
      update public.listings set status = 'active', delete_at = null,
        trade_duration_days = coalesce(item.trade_duration_days, 30),
        trade_expires_at = coalesce(item.trade_expires_at, ts + interval '720 hours')
      where id = p_listing_id;
    when p_action = 'edit' and item.status in ('draft','active') then
      update public.listings set title = coalesce(p_title,title),
        description = coalesce(p_description,description),
        price_tetri = case when listing_type in ('sale','both') then coalesce(p_price_tetri,price_tetri) end
        where id = p_listing_id;
    else raise exception 'Listing is unavailable for this action' using errcode = '22023';
  end case;
end;
$function$;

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
      when 'listing_trade_expired' then 'Your listing was archived'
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
      message_body := 'The listing period for “'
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
