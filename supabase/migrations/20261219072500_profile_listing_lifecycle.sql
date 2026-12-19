-- Keep historical foreign keys intact. A future deletion time can only be
-- cancelled by restoring the archive before the original trade deadline.
alter table public.listings add column delete_at timestamptz
  check (delete_at is null or status = 'archived');

update public.listings set delete_at = trade_expires_at
where status = 'archived' and trade_expires_at is not null;

create policy listings_before_deletion on public.listings
  as restrictive for select to anon, authenticated
  using (delete_at is null or delete_at > statement_timestamp());

create or replace function plata_private.manage_profile_listing(
  p_listing_id uuid, p_action text, p_title text, p_description text, p_price_tetri bigint
) returns void language plpgsql security definer set search_path = '' as $$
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
      and (t.status = 'accepted' or (t.status = 'pending' and t.response_deadline > ts))) then
    raise exception 'Listing has an open trade offer';
  end if;
  case
    when p_action = 'delete' and item.status in ('active','archived') then
      update public.listings set status = 'archived', delete_at = ts where id = p_listing_id;
    when p_action = 'archive' and item.status = 'active' then
      if item.trade_expires_at <= ts then
        raise exception 'The trade deadline has passed. This listing cannot be archived.';
      end if;
      update public.listings set status = 'archived', delete_at = item.trade_expires_at
        where id = p_listing_id;
    when p_action = 'restore' and item.status = 'archived'
      and item.published_at is not null and (item.trade_expires_at is null or item.trade_expires_at > clock_timestamp()) then
      update public.listings set status = 'active', delete_at = null where id = p_listing_id;
    when p_action = 'edit' and item.status in ('draft','active') then
      update public.listings set title = coalesce(p_title,title),
        description = coalesce(p_description,description),
        price_tetri = case when listing_type in ('sale','both') then coalesce(p_price_tetri,price_tetri) end
        where id = p_listing_id;
    else raise exception 'Listing is unavailable for this action' using errcode = '22023';
  end case;
end;
$$;
