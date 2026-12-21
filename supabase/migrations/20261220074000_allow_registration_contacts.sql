create or replace function plata_private.require_registration()
returns void language plpgsql stable set search_path = '' as $$
declare
  method text := coalesce(current_setting('request.method', true), '');
  path text := coalesce(current_setting('request.path', true), '');
begin
  if current_user = 'authenticated' and plata_private.registration_pending()
    and not (
      (method = 'GET' and path = '/cities')
      or (method = 'POST' and path in (
        '/rpc/complete_registration', '/rpc/registration_password_saved', '/rpc/finish_registration'
      ))
    ) then
    raise insufficient_privilege using message = 'Complete registration to use Plata.';
  end if;
end;
$$;
