-- Separate ADMIN LOGIN and CLIENT LOGIN: every session records the portal it was created through.
-- An admin-portal session is only valid for agency staff, a client-portal session only for client logins
-- (checked on every request in src/services/auth.ts). Additive; still 32 tables.
alter table agency.sessions add column if not exists portal text check (portal in ('admin','client'));
