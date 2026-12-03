-- Phase 4: five roles, first-owner setup, password management, integration on/off.
-- Maps the five product roles onto the existing model without breaking current users:
--   Super Admin        = profiles.role 'owner'  (exactly one per agency)
--   Agency Admin       = profiles.role 'admin'  (new)
--   Agency Team Member = profiles.role 'member'
--   Client Admin       = profiles.role 'client' + client_users.client_role 'admin'  (default: existing client logins keep their access)
--   Client Team Member = profiles.role 'client' + client_users.client_role 'member' (read-only portal: no approvals, no billing)
-- No new tables (still 32). Additive and reversible.

alter table agency.profiles drop constraint if exists profiles_role_check;
alter table agency.profiles add constraint profiles_role_check check (role in ('owner','admin','member','client'));
alter table agency.profiles add column if not exists must_change_password boolean not null default false;
create unique index if not exists profiles_one_owner_per_agency on agency.profiles (agency_id) where role = 'owner';

alter table agency.client_users add column if not exists client_role text not null default 'admin'
  check (client_role in ('admin','member'));

-- Password reset tokens live with the password hash in the deny-all credentials table.
alter table agency.credentials add column if not exists reset_token_hash text,
                               add column if not exists reset_expires_at timestamptz;

-- Integrations can be switched off without removing credentials; remember the last successful test.
alter table agency.integrations add column if not exists enabled boolean not null default true,
                                add column if not exists last_success_at timestamptz;

-- ---------- role helpers ----------
create or replace function agency.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select role in ('owner','admin','member') from agency.profiles where id = auth.uid()), false)
$$;

create function agency.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select role in ('owner','admin') from agency.profiles where id = auth.uid()), false)
$$;

create function agency.my_admin_client_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select client_id from agency.client_users where user_id = auth.uid() and client_role = 'admin'
$$;

revoke all on function agency.is_admin(), agency.my_admin_client_ids() from public, anon;
grant execute on function agency.is_admin(), agency.my_admin_client_ids() to authenticated;

-- ---------- Agency Admin: agency settings, client deletion, client logins, audit log ----------
drop policy agencies_update on agency.agencies;
create policy agencies_update on agency.agencies for update to authenticated
  using (id = agency.current_agency_id() and agency.is_admin())
  with check (id = agency.current_agency_id() and agency.is_admin());

drop policy clients_delete on agency.clients;
create policy clients_delete on agency.clients for delete to authenticated
  using (agency_id = agency.current_agency_id() and agency.is_admin());

drop policy client_users_owner_write on agency.client_users;
create policy client_users_admin_write on agency.client_users for all to authenticated
  using (agency_id = agency.current_agency_id() and agency.is_admin())
  with check (agency_id = agency.current_agency_id() and agency.is_admin());

drop policy audit_select on agency.audit_logs;
create policy audit_select on agency.audit_logs for select to authenticated
  using (agency_id = agency.current_agency_id() and agency.is_admin());

-- ---------- Client Team Member: no billing visibility ----------
drop policy invoices_select on agency.invoices;
create policy invoices_select on agency.invoices for select to authenticated using (
  (agency_id = agency.current_agency_id() and agency.is_staff()) or client_id in (select agency.my_admin_client_ids()));
drop policy client_subscriptions_select on agency.client_subscriptions;
create policy client_subscriptions_select on agency.client_subscriptions for select to authenticated using (
  (agency_id = agency.current_agency_id() and agency.is_staff()) or client_id in (select agency.my_admin_client_ids()));

-- ---------- Client Team Member: cannot approve or reject content ----------
create or replace function agency.client_review_post(p_post uuid, p_decision text, p_comment text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_decision not in ('approved','changes_requested') then raise exception 'invalid decision'; end if;
  update agency.content_posts
     set status = p_decision, review_comment = left(p_comment, 1000)
   where id = p_post and status = 'in_review'
     and (client_id in (select agency.my_admin_client_ids())
          or (agency_id = agency.current_agency_id() and agency.is_staff()));
  if not found then raise exception 'post not found or not in review'; end if;
end $$;
