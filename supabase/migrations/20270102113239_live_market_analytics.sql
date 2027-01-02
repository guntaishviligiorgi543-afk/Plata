alter table public.market_snapshots alter column category_slug drop not null;
create unique index market_snapshots_whole_market_unique
  on public.market_snapshots (market, period, period_start, metric, source_name)
  where category_slug is null;

create table plata_private.listing_view_days (
  day date not null,
  category_slug text not null references public.categories(slug),
  total bigint not null check (total >= 0),
  primary key (day, category_slug)
);

create table plata_private.listing_view_coverage (
  first_complete_day date primary key
);
insert into plata_private.listing_view_coverage
values ((now() at time zone 'Asia/Tbilisi')::date + 1);

create or replace function plata_private.count_listing_view()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  with counted as (
    insert into public.listing_view_totals (listing_id, view_count)
    select id, 1 from public.listings where id = new.listing_id and status = 'active'
    on conflict (listing_id) do update set view_count = public.listing_view_totals.view_count + 1
    returning listing_id
  )
  insert into plata_private.listing_view_days (day, category_slug, total)
  select (now() at time zone 'Asia/Tbilisi')::date, listing.category_slug, 1
  from counted join public.listings listing on listing.id = counted.listing_id
  where listing.title not like 'Plata QA %'
  on conflict (day, category_slug) do update set total = plata_private.listing_view_days.total + 1;
  return null;
end;
$$;

create function plata_private.refresh_plata_market_snapshots()
returns void language plpgsql set search_path = '' as $$
declare
  last_day date := (now() at time zone 'Asia/Tbilisi')::date - 1;
  first_view_day date;
begin
  if not pg_try_advisory_xact_lock(811220701) then return; end if;
  select first_complete_day into strict first_view_day from plata_private.listing_view_coverage;

  delete from plata_private.listing_view_days where day < last_day - 90;
  delete from public.market_snapshots where market = 'georgia' and source_name = 'Plata';

  insert into public.market_snapshots
    (market, period, period_start, period_end, metric, category_slug, value, source_name)
  with windows as (
    select 'day'::text as period, last_day - offset_day as start_day, last_day - offset_day as end_day
    from generate_series(0, 30) offset_day
    union all
    select kind, last_day - (offset_window + 1) * days + 1, last_day - offset_window * days
    from (values ('week', 7), ('month', 30)) durations(kind, days)
    cross join generate_series(0, 1) offset_window
  ), categories as (
    select slug from public.categories union all select null::text
  ), published as (
    select category_slug, price_tetri, (published_at at time zone 'Asia/Tbilisi')::date as day
    from public.listings
    where published_at >= ((last_day - 59)::timestamp at time zone 'Asia/Tbilisi')
      and status <> 'draft' and title not like 'Plata QA %'
  ), offers as (
    select listing.category_slug, (offer.created_at at time zone 'Asia/Tbilisi')::date as day
    from public.trade_offers offer join public.listings listing on listing.id = offer.requested_id
    where offer.created_at >= ((last_day - 59)::timestamp at time zone 'Asia/Tbilisi')
      and listing.title not like 'Plata QA %'
  )
  select 'georgia', reporting.period, reporting.start_day, reporting.end_day, metric.name, category.slug,
    metric.value, 'Plata'
  from windows reporting
  cross join categories category
  cross join lateral (
    select count(*) as listing_count, count(price_tetri) as price_count,
      percentile_cont(0.5) within group (order by price_tetri) / 100 as median_price
    from published listing
    where listing.day between reporting.start_day and reporting.end_day
      and (category.slug is null or listing.category_slug = category.slug)
  ) listings
  cross join lateral (values
    ('new_listings', listings.listing_count::numeric),
    ('median_asking_price_sample_count', listings.price_count::numeric),
    ('median_asking_price_gel', listings.median_price::numeric),
    ('trade_offers', (select count(*) from offers offer
      where offer.day between reporting.start_day and reporting.end_day
        and (category.slug is null or offer.category_slug = category.slug))::numeric),
    ('listing_views', case when reporting.start_day >= first_view_day then
      (select coalesce(sum(views.total), 0) from plata_private.listing_view_days views
        where views.day between reporting.start_day and reporting.end_day
          and (category.slug is null or views.category_slug = category.slug))::numeric end)
  ) metric(name, value)
  where metric.value is not null;
end;
$$;

create table plata_private.market_wikipedia_days (
  category_slug text not null references public.categories(slug),
  day date not null,
  views bigint not null check (views >= 0),
  primary key (category_slug, day)
);

create function plata_private.refresh_wikipedia_market_snapshots()
returns void language plpgsql set search_path = '' as $$
declare
  available_through date := (now() at time zone 'UTC')::date - 2;
  latest_complete date;
  topic record;
  response extensions.http_response;
  endpoint constant text := 'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia.org/all-access/user/';
begin
  if not pg_try_advisory_xact_lock(811220702) then return; end if;
  perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS', '3000');
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '6000');

  for topic in select * from (values ('phones', 'Smartphone'), ('laptops', 'Laptop'),
    ('accessories', 'Computer_keyboard'), ('home-appliances', 'Home_appliance')) as topics(category_slug, article)
  loop
    select * into response from extensions.http(('GET', endpoint || topic.article || '/daily/'
      || to_char(available_through - 70, 'YYYYMMDD') || '/' || to_char(available_through, 'YYYYMMDD'),
      array[extensions.http_header('User-Agent', 'PlataAnalytics/1.0 (https://getplata.store/contact)')],
      null, null)::extensions.http_request);
    if response.status <> 200 then
      raise exception 'Wikimedia pageviews failed for % (HTTP %)', topic.article, response.status;
    end if;

    insert into plata_private.market_wikipedia_days (category_slug, day, views)
    select topic.category_slug, to_date(left(item->>'timestamp', 8), 'YYYYMMDD'), (item->>'views')::bigint
    from jsonb_array_elements(response.content::jsonb->'items') item
    on conflict (category_slug, day) do update set views = excluded.views;
  end loop;
  perform extensions.http_reset_curlopt();

  select max(complete.day) into latest_complete from (
    select day from plata_private.market_wikipedia_days where day <= available_through
    group by day having count(*) = 4
  ) complete;
  if latest_complete is null then raise exception 'No complete Wikimedia reporting day'; end if;

  delete from plata_private.market_wikipedia_days where day < latest_complete - 90;
  delete from public.market_snapshots where market = 'global' and source_name = 'Wikimedia'
    and metric = 'wikipedia_article_views';

  insert into public.market_snapshots
    (market, period, period_start, period_end, metric, category_slug, value, source_name, source_url)
  with windows as (
    select 'day'::text as period, latest_complete - offset_day as start_day, latest_complete - offset_day as end_day
    from generate_series(0, 30) offset_day
    union all
    select kind, latest_complete - (offset_window + 1) * days + 1, latest_complete - offset_window * days
    from (values ('week', 7), ('month', 30)) durations(kind, days)
    cross join generate_series(0, 1) offset_window
  )
  select 'global', reporting.period, reporting.start_day, reporting.end_day, 'wikipedia_article_views',
    views.category_slug, sum(views.views), 'Wikimedia',
    endpoint || case views.category_slug when 'phones' then 'Smartphone' when 'laptops' then 'Laptop'
      when 'accessories' then 'Computer_keyboard' else 'Home_appliance' end
    || '/daily/' || to_char(reporting.start_day, 'YYYYMMDD') || '/' || to_char(reporting.end_day, 'YYYYMMDD')
  from windows reporting
  join plata_private.market_wikipedia_days views on views.day between reporting.start_day and reporting.end_day
  group by reporting.period, reporting.start_day, reporting.end_day, views.category_slug
  having count(*) = reporting.end_day - reporting.start_day + 1;
exception when others then
  perform extensions.http_reset_curlopt();
  raise;
end;
$$;

revoke execute on function plata_private.refresh_plata_market_snapshots() from public, anon, authenticated;
revoke execute on function plata_private.refresh_wikipedia_market_snapshots() from public, anon, authenticated;

select cron.schedule('plata-refresh-local-market', '15 21 * * *', 'select plata_private.refresh_plata_market_snapshots()');
select cron.schedule('plata-refresh-global-market', '45 09 * * *', 'select plata_private.refresh_wikipedia_market_snapshots()');
select plata_private.refresh_plata_market_snapshots();
