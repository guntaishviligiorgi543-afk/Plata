create table public.listing_view_totals (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  view_count bigint not null check (view_count > 0)
);

alter table public.listing_view_totals enable row level security;
revoke all on public.listing_view_totals from public, anon, authenticated;
grant select on public.listing_view_totals to anon, authenticated;

create policy "Read active listing view totals"
  on public.listing_view_totals for select to anon, authenticated
  using (exists (
    select 1 from public.listings
    where listings.id = listing_view_totals.listing_id and listings.status = 'active'
  ));

-- The trigger increments the total without retaining individual view events.
create table public.listing_view_events (listing_id uuid not null);
alter table public.listing_view_events enable row level security;
revoke all on public.listing_view_events from public, anon, authenticated;
grant insert (listing_id) on public.listing_view_events to anon, authenticated;

create policy "Submit listing view"
  on public.listing_view_events for insert to anon, authenticated
  with check (true);

create function plata_private.count_listing_view()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.listing_view_totals (listing_id, view_count)
  select id, 1 from public.listings
  where id = new.listing_id and status = 'active'
  on conflict (listing_id) do update
    set view_count = public.listing_view_totals.view_count + 1;
  return null;
end;
$$;

revoke all on function plata_private.count_listing_view() from public, anon, authenticated;

create trigger count_listing_view
  before insert on public.listing_view_events
  for each row execute function plata_private.count_listing_view();

notify pgrst, 'reload schema';
