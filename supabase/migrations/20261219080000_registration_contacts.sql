create table public.cities (name text primary key);
alter table public.cities enable row level security;
revoke all on public.cities from public, anon, authenticated;
grant select on public.cities to authenticated;
create policy cities_read on public.cities for select to authenticated using (true);

insert into public.cities(name) values
  ('Tbilisi'), ('Batumi'), ('Kutaisi'), ('Rustavi'), ('Gori'),
  ('Zugdidi'), ('Poti'), ('Kobuleti'), ('Khashuri'), ('Samtredia'),
  ('Senaki'), ('Zestaponi'), ('Marneuli'), ('Telavi'), ('Akhaltsikhe'),
  ('Ozurgeti'), ('Borjomi'), ('Mtskheta'), ('Gurjaani'), ('Ambrolauri');

create table plata_private.profile_phones (
  user_id uuid primary key references auth.users(id) on delete cascade,
  phone text not null check (phone ~ '^[+]995[0-9]{9}$')
);
alter table plata_private.profile_phones enable row level security;
revoke all on plata_private.profile_phones from public, anon, authenticated;

create function plata_private.finish_registration(p_city text, p_phone text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise insufficient_privilege; end if;
  perform 1 from plata_private.registration where user_id = uid for update;
  if not found then return; end if;
  if p_city is not null and not exists(select from public.cities where name = p_city) then
    raise exception 'Select a listed city.';
  end if;
  perform plata_private.complete_registration();
  if p_city is not null then
    update public.profiles set city = p_city where id = uid;
  end if;
  if p_phone is not null then
    insert into plata_private.profile_phones(user_id, phone) values (uid,p_phone);
  end if;
end;
$$;
create function public.finish_registration(p_city text, p_phone text)
returns void language sql security invoker set search_path = '' as $$
  select plata_private.finish_registration(p_city,p_phone);
$$;
revoke all on function plata_private.finish_registration(text,text), public.finish_registration(text,text) from public,anon;
grant execute on function plata_private.finish_registration(text,text), public.finish_registration(text,text) to authenticated;
