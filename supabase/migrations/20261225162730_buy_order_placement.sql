create table public.buy_offers (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id),
  conversation_id uuid not null references public.conversations(id),
  buyer_id uuid not null references public.profiles(id),
  seller_id uuid not null references public.profiles(id),
  price_tetri bigint not null check (price_tetri between 1 and 1000000000),
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'pending' check (status in ('pending','selected','declined','completed')),
  order_id uuid unique references public.orders(id),
  remove_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  check (buyer_id <> seller_id),
  unique (listing_id, buyer_id)
);
create index buy_offers_conversation on public.buy_offers(conversation_id);
create unique index buy_offers_one_selected on public.buy_offers(listing_id) where status in ('selected','completed');
alter table public.buy_offers enable row level security;
revoke all on public.buy_offers from public, anon, authenticated;
grant select on public.buy_offers to authenticated;
create policy buy_offer_participants on public.buy_offers for select to authenticated using (
  (select auth.uid()) in (buyer_id, seller_id) and not (select plata_private.registration_pending())
);

create table public.buy_offer_prices (
  listing_id uuid primary key references public.listings(id),
  last_price_tetri bigint not null
);
alter table public.buy_offer_prices enable row level security;
revoke all on public.buy_offer_prices from public, anon, authenticated;
grant select on public.buy_offer_prices to anon, authenticated;
create policy buy_offer_prices_read on public.buy_offer_prices for select to anon, authenticated using (
  exists (select 1 from public.listings l where l.id = listing_id and l.status = 'active')
);

create function plata_private.place_buy_offer(p_listing uuid, p_price bigint, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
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
  if not found or item.status <> 'active' or item.listing_type not in ('sale','both') or item.owner_id = actor then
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
end $$;

CREATE OR REPLACE FUNCTION plata_private.resolve_order_internal(p_order_id uuid, p_action text, p_handover_started boolean DEFAULT NULL::boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.orders; u uuid:=auth.uid(); final_status text; item_status text; changed int;
begin
 select * into o from public.orders where id=p_order_id and u in(buyer_id,seller_id) for update;
 if not found then raise exception 'Order not available'; end if;
 if p_action='confirm_receipt' and u=o.buyer_id then
  final_status:='completed'; item_status:='sold';
 elsif p_action='cancel' and p_handover_started is false then
  final_status:='cancelled'; item_status:='active';
 else raise exception 'Order action unavailable'; end if;
 if o.status=final_status then return; end if;
 if o.status<>'reserved' then raise exception 'Order is already closed'; end if;
 perform 1 from public.listings l join public.order_items i on i.listing_id=l.id
 where i.order_id=o.id order by l.id for update of l;
 update public.listings l set status=item_status
 from public.order_items i where i.order_id=o.id and i.listing_id=l.id and l.status='reserved';
 get diagnostics changed=row_count;
 if changed<>(select count(*) from public.order_items where order_id=o.id) then raise exception 'Order items are no longer reserved'; end if;
 update public.orders set status=final_status,closed_at=clock_timestamp() where id=o.id;
end $function$
;
revoke all on function plata_private.resolve_order_internal(uuid,text,boolean) from public,anon,authenticated,service_role;

create or replace function public.resolve_order(p_order_id uuid,p_action text,p_handover_started boolean default null)
returns void language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.buy_offers where order_id=p_order_id) then
    raise exception 'Open the buy order conversation to manage this order.';
  end if;
  perform plata_private.resolve_order_internal(p_order_id,p_action,p_handover_started);
end $$;

create function plata_private.act_on_buy_offer(p_offer uuid,p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  offer public.buy_offers;
  item public.listings;
  order_key uuid;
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
    if offer.status<>'pending' or item.status<>'active' then raise exception 'This listing is no longer available.'; end if;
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
end $$;

create function public.place_buy_offer(p_listing uuid,p_price bigint,p_note text)
returns uuid language sql set search_path='' as $$ select plata_private.place_buy_offer(p_listing,p_price,p_note); $$;
create function public.act_on_buy_offer(p_offer uuid,p_action text)
returns void language sql set search_path='' as $$ select plata_private.act_on_buy_offer(p_offer,p_action); $$;
revoke all on function public.place_buy_offer(uuid,bigint,text),public.act_on_buy_offer(uuid,text),
  plata_private.place_buy_offer(uuid,bigint,text),plata_private.act_on_buy_offer(uuid,text)
from public,anon,authenticated,service_role;
grant execute on function public.place_buy_offer(uuid,bigint,text),public.act_on_buy_offer(uuid,text),
  plata_private.place_buy_offer(uuid,bigint,text),plata_private.act_on_buy_offer(uuid,text) to authenticated;

select cron.schedule('plata-hide-sold-listings','* * * * *', $job$
  with removed as (
    update public.listings l set status='archived',delete_at=b.remove_at
    from public.buy_offers b where b.listing_id=l.id and l.status='sold'
      and b.status='completed' and b.remove_at<=clock_timestamp() returning b.id
  ) update public.buy_offers b set remove_at=null from removed where b.id=removed.id;
$job$);

CREATE OR REPLACE FUNCTION plata_private.send_trade_notifications()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
    select q.*, u.email, coalesce(o.conversation_id, b.conversation_id) as conversation_id, o.status as trade_status
    from public.notification_outbox q
    left join auth.users u on u.id=q.recipient_id and u.email_confirmed_at is not null
    left join public.trade_offers o on o.id=q.entity_id
    left join public.buy_offers b on b.id=q.entity_id
    where q.sent_at is null and q.failed_at is null and q.next_attempt_at<=now()
      and q.event_type in ('trade_accepted','trade_declined','trade_completed',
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
end $function$;
notify pgrst, 'reload schema';
