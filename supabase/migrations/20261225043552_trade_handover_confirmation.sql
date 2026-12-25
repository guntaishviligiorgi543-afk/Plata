alter table public.trade_offers
  add column cancel_requested_by uuid,
  add column problem_reported_by uuid;

-- All handover actions lock the offer before checking or changing its state.
create function plata_private.lock_member_trade(p_offer uuid)
returns public.trade_offers
language plpgsql
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  offer public.trade_offers;
begin
  if actor is null or plata_private.registration_pending() then
    raise insufficient_privilege using message = 'Complete registration to use Plata.';
  end if;

  select t.* into offer
  from public.trade_offers t
  join public.conversations c on c.id = t.conversation_id
  where t.id = p_offer and actor in (c.initiator_id, c.owner_id)
  for update of t;
  if not found then
    raise insufficient_privilege using message = 'Trade not available.';
  end if;
  return offer;
end;
$$;

create or replace function plata_private.confirm_trade_receipt(p_offer uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  offer public.trade_offers := plata_private.lock_member_trade(p_offer);
begin
  if offer.status = 'completed' and exists (
    select 1 from public.trade_confirmations where offer_id = p_offer and user_id = actor
  ) then return; end if;
  if offer.status <> 'accepted' then
    raise exception 'Trade is not awaiting handover.';
  end if;
  if offer.problem_reported_by is not null then
    raise exception 'Resolve the reported problem before confirming receipt.';
  end if;

  perform 1 from public.listings
  where id in (offer.requested_id, offer.offered_id) order by id for update;
  if (select count(*) from public.listings
      where id in (offer.requested_id, offer.offered_id) and status = 'reserved') <> 2 then
    raise exception 'The trade devices are no longer reserved.';
  end if;

  insert into public.trade_confirmations (offer_id, user_id, confirmed_at)
  values (p_offer, actor, clock_timestamp()) on conflict (offer_id, user_id) do nothing;
  if (select count(*) from public.trade_confirmations confirmation
      join public.conversations thread on thread.id = offer.conversation_id
      where confirmation.offer_id = p_offer
        and confirmation.user_id in (thread.initiator_id, thread.owner_id)) = 2 then
    update public.listings set status = 'traded' where id in (offer.requested_id, offer.offered_id);
    update public.trade_offers set status = 'completed', cancel_requested_by = null where id = p_offer;
  elsif offer.cancel_requested_by is not null then
    update public.trade_offers set cancel_requested_by = null where id = p_offer;
  end if;
end;
$$;

create or replace function public.confirm_trade_receipt(p_offer uuid)
returns void language sql security invoker set search_path = ''
as $$ select plata_private.confirm_trade_receipt(p_offer); $$;

create function plata_private.cancel_trade(p_offer uuid, p_handover_started boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  offer public.trade_offers := plata_private.lock_member_trade(p_offer);
  cancelled_at timestamptz;
begin
  if offer.status = 'cancelled' then return; end if;
  if offer.status <> 'accepted' or p_handover_started is distinct from false
    or offer.problem_reported_by is not null
    or exists (select 1 from public.trade_confirmations where offer_id = p_offer) then
    raise exception 'Cancellation is only available before handover.';
  end if;

  if offer.cancel_requested_by is null then
    update public.trade_offers set cancel_requested_by = actor where id = p_offer;
    return;
  end if;
  if offer.cancel_requested_by = actor then return; end if;

  perform 1 from public.listings
  where id in (offer.requested_id, offer.offered_id) order by id for update;
  cancelled_at := clock_timestamp();
  update public.listings
  set status = case when listing_type = 'trade' and trade_expires_at <= cancelled_at
          then 'archived' else 'active' end,
      delete_at = case when listing_type = 'trade' and trade_expires_at <= cancelled_at
          then trade_expires_at else null end
  where id in (offer.requested_id, offer.offered_id) and status = 'reserved';
  update public.trade_offers set status = 'cancelled', cancel_requested_by = null where id = p_offer;
end;
$$;

create or replace function public.cancel_trade(p_offer uuid, p_handover_started boolean)
returns void language sql security invoker set search_path = ''
as $$ select plata_private.cancel_trade(p_offer, p_handover_started); $$;

create function plata_private.report_trade_problem(p_trade_id uuid, p_description text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  offer public.trade_offers := plata_private.lock_member_trade(p_trade_id);
  result_id uuid;
begin
  if p_description is null or length(btrim(p_description)) not between 1 and 3800 then
    raise exception 'Enter a problem description.';
  end if;
  if offer.status not in ('accepted', 'completed') then
    raise exception 'Trade not available.';
  end if;
  if offer.problem_reported_by is not null then
    raise exception 'A problem has already been reported for this trade.';
  end if;

  insert into public.messages (conversation_id, sender_id, body)
  values (offer.conversation_id, actor, 'Trade problem: ' || btrim(p_description))
  returning id into result_id;
  if offer.status = 'accepted' then
    update public.trade_offers set problem_reported_by = actor, cancel_requested_by = null
    where id = p_trade_id;
  end if;
  return result_id;
end;
$$;

create or replace function public.report_trade_problem(p_trade_id uuid, p_description text)
returns uuid language sql security invoker set search_path = ''
as $$ select plata_private.report_trade_problem(p_trade_id, p_description); $$;

create function plata_private.update_trade_handover(p_offer uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  offer public.trade_offers := plata_private.lock_member_trade(p_offer);
begin
  if offer.status <> 'accepted' then raise exception 'Trade not available.'; end if;
  if p_action = 'keep_trade' then
    update public.trade_offers set cancel_requested_by = null where id = p_offer;
  elsif p_action = 'resolve_problem' and offer.problem_reported_by = actor then
    update public.trade_offers set problem_reported_by = null where id = p_offer;
    insert into public.messages (conversation_id, sender_id, body)
    values (offer.conversation_id, actor, 'Trade problem marked resolved.');
  else
    raise exception 'This action is unavailable.';
  end if;
end;
$$;

create function public.update_trade_handover(p_offer uuid, p_action text)
returns void language sql security invoker set search_path = ''
as $$ select plata_private.update_trade_handover(p_offer, p_action); $$;

create function public.my_profile_trades_with_handover()
returns table (
  offer_id uuid, conversation_id uuid, status text, created_at timestamptz, accepted_at timestamptz,
  response_deadline timestamptz, partner_id uuid, partner_name text, partner_avatar text,
  offered_device jsonb, received_device jsonb, first_confirmed_at timestamptz, confirmed_by_me boolean,
  problem_reported boolean, cancellation_requested boolean
)
language sql stable security invoker set search_path = ''
as $$
  select t.*, receipt.first_confirmed_at, coalesce(receipt.confirmed_by_me, false),
    o.problem_reported_by is not null, o.cancel_requested_by is not null
  from public.my_profile_trades() t
  join public.trade_offers o on o.id = t.offer_id
  left join lateral (
    select min(c.confirmed_at) as first_confirmed_at,
      bool_or(c.user_id = (select auth.uid())) as confirmed_by_me
    from public.trade_confirmations c
    where c.offer_id = t.offer_id and o.status = 'accepted'
  ) receipt on true
  order by t.created_at desc, t.offer_id;
$$;

revoke all on function plata_private.lock_member_trade(uuid) from public, anon, authenticated, service_role;
revoke all on function
  plata_private.confirm_trade_receipt(uuid), public.confirm_trade_receipt(uuid),
  plata_private.cancel_trade(uuid, boolean), public.cancel_trade(uuid, boolean),
  plata_private.report_trade_problem(uuid, text), public.report_trade_problem(uuid, text),
  plata_private.update_trade_handover(uuid, text), public.update_trade_handover(uuid, text),
  public.my_profile_trades_with_handover()
from public, anon, authenticated, service_role;
grant execute on function
  plata_private.confirm_trade_receipt(uuid), public.confirm_trade_receipt(uuid),
  plata_private.cancel_trade(uuid, boolean), public.cancel_trade(uuid, boolean),
  plata_private.report_trade_problem(uuid, text), public.report_trade_problem(uuid, text),
  plata_private.update_trade_handover(uuid, text), public.update_trade_handover(uuid, text),
  public.my_profile_trades_with_handover()
to authenticated;

notify pgrst, 'reload schema';
