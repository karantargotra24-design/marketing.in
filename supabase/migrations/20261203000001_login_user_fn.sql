-- Phase 5: a narrow, audited path for creating login rows.
-- On Supabase, auth.users belongs to supabase_auth_admin. The postgres role may insert into it but cannot grant that
-- right to the app's own database login. Instead of giving the app server broad write access to Supabase's auth schema,
-- this one SECURITY DEFINER function creates a login row and nothing else. Only the app server login may call it.
create or replace function agency.create_login_user(p_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if p_email is null or p_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' or char_length(p_email) > 254 then
    raise exception 'invalid email';
  end if;
  insert into auth.users (id, email, aud, role) values (gen_random_uuid(), lower(p_email), 'authenticated', 'authenticated') returning id into v;
  return v;
end $$;

revoke all on function agency.create_login_user(text) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'growthos_app') then
    grant execute on function agency.create_login_user(text) to growthos_app;
  end if;
end $$;
