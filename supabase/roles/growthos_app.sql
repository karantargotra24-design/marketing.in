-- Least-privilege database login for the Growth OS app server (Hostinger).
-- Create the role yourself with a password you never paste anywhere but the server's DATABASE_URL, e.g. in the
-- Supabase SQL editor: create role growthos_app login bypassrls connection limit 20 password '<generated>';
-- (A pre-hashed 'SCRAM-SHA-256$…' verifier also works, so the plain password never leaves your machine.)
-- Then run this file. BYPASSRLS is needed for the app's audited system paths (login, webhooks, scheduler);
-- every signed-in user's query switches to the "authenticated" role, where RLS applies.
-- Pooler username: growthos_app.<project-ref>   (Supavisor transaction mode, port 6543, sslmode=require)
-- Remove: revoke all on all tables in schema agency from growthos_app; … ; drop owned by growthos_app; drop role growthos_app;
grant authenticated to growthos_app;
grant usage on schema agency, auth to growthos_app;
grant select, insert, update, delete on all tables in schema agency to growthos_app;
grant usage, select on all sequences in schema agency to growthos_app;
grant execute on all functions in schema agency to growthos_app;
grant select on auth.users to growthos_app;                 -- writes go through agency.create_login_user() only
grant select on public.scapeos_migrations to growthos_app;  -- health check reads the migration list
