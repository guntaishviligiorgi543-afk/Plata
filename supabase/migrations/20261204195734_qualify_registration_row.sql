create or replace function plata_private.complete_registration()
returns void language plpgsql security definer set search_path = ''
as $$
declare
  pending_record plata_private.registration%rowtype;
begin
  if auth.uid() is null then
    raise insufficient_privilege using message = 'Sign in to complete registration.';
  end if;

  select * into pending_record from plata_private.registration
    where user_id = auth.uid() for update;
  if not found then
    return;
  end if;
  if not pending_record.password_saved then
    raise insufficient_privilege using message = 'Set your password before completing registration.';
  end if;

  insert into public.profiles (id, display_name)
    values (pending_record.user_id, pending_record.display_name)
    on conflict (id) do update set display_name = excluded.display_name;
  delete from plata_private.registration where user_id = pending_record.user_id;
end;
$$;
