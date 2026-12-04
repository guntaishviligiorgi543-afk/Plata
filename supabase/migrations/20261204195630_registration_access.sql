create schema if not exists plata_private;
revoke all on schema plata_private from public;
grant usage on schema plata_private to anon, authenticated;

create table plata_private.registration (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  password_saved boolean not null default false
);
alter table plata_private.registration enable row level security;

create function plata_private.track_registration()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.raw_user_meta_data -> 'plata_pending_registration' = 'true'::jsonb then
      insert into plata_private.registration (user_id, display_name)
      values (new.id, coalesce(nullif(left(btrim(concat_ws(' ',
        nullif(btrim(new.raw_user_meta_data ->> 'first_name'), ''),
        nullif(btrim(new.raw_user_meta_data ->> 'last_name'), '')
      )), 80), ''), 'Plata member'));
    end if;
  elsif old.encrypted_password is distinct from new.encrypted_password
    and nullif(new.encrypted_password, '') is not null
    and new.email_confirmed_at is not null then
    update plata_private.registration set password_saved = true where user_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function plata_private.track_registration() from public, anon, authenticated;

create trigger plata_registration_started after insert on auth.users
for each row execute function plata_private.track_registration();
create trigger plata_registration_password after update of encrypted_password on auth.users
for each row execute function plata_private.track_registration();

create function plata_private.registration_pending()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists(select 1 from plata_private.registration where user_id = auth.uid());
$$;
revoke all on function plata_private.registration_pending() from public;
grant execute on function plata_private.registration_pending() to anon, authenticated;

create function plata_private.require_registration()
returns void language plpgsql stable set search_path = ''
as $$
begin
  if current_user = 'authenticated' and plata_private.registration_pending()
    and not (
      coalesce(current_setting('request.method', true), '') = 'POST'
      and coalesce(current_setting('request.path', true), '') in
        ('/rpc/complete_registration', '/rpc/registration_password_saved')
    ) then
    raise insufficient_privilege using message = 'Complete registration to use Plata.';
  end if;
end;
$$;
revoke all on function plata_private.require_registration() from public;
grant execute on function plata_private.require_registration() to anon, authenticated, service_role;
grant usage on schema plata_private to service_role;

create function plata_private.complete_registration()
returns void language plpgsql security definer set search_path = ''
as $$
declare
  registration plata_private.registration%rowtype;
begin
  if auth.uid() is null then
    raise insufficient_privilege using message = 'Sign in to complete registration.';
  end if;

  select * into registration from plata_private.registration
    where user_id = auth.uid() for update;
  if not found then
    return;
  end if;
  if not registration.password_saved then
    raise insufficient_privilege using message = 'Set your password before completing registration.';
  end if;

  insert into public.profiles (id, display_name)
    values (registration.user_id, registration.display_name)
    on conflict (id) do update set display_name = excluded.display_name;
  delete from plata_private.registration where user_id = registration.user_id;
end;
$$;
revoke all on function plata_private.complete_registration() from public;
grant execute on function plata_private.complete_registration() to authenticated;

create function public.complete_registration()
returns void language sql set search_path = ''
as $$ select plata_private.complete_registration(); $$;
revoke all on function public.complete_registration() from public, anon;
grant execute on function public.complete_registration() to authenticated;

create function plata_private.registration_password_saved()
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((select password_saved from plata_private.registration where user_id = auth.uid()), false);
$$;
revoke all on function plata_private.registration_password_saved() from public;
grant execute on function plata_private.registration_password_saved() to authenticated;

create function public.registration_password_saved()
returns boolean language sql stable set search_path = ''
as $$ select plata_private.registration_password_saved(); $$;
revoke all on function public.registration_password_saved() from public, anon;
grant execute on function public.registration_password_saved() to authenticated;

do $$
declare protected_table text;
begin
  foreach protected_table in array array[
    'profiles', 'listings', 'listing_images', 'cart_items', 'conversations', 'messages',
    'trade_offers', 'trade_offer_revisions', 'trade_confirmations', 'orders', 'order_items', 'reviews'
  ] loop
    execute format(
      'create policy registration_required on public.%I as restrictive for all to authenticated
        using (not (select plata_private.registration_pending()))
        with check (not (select plata_private.registration_pending()))',
      protected_table
    );
  end loop;
end;
$$;

create policy registration_required on storage.objects as restrictive for all to authenticated
using (not (select plata_private.registration_pending()))
with check (not (select plata_private.registration_pending()));

alter role authenticator set pgrst.db_pre_request = 'plata_private.require_registration';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
