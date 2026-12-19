-- Subscription & feature-entitlement engine.
-- Additive only: plans gain modules/limits/trial/grace settings, subscriptions can be assigned manually (trial, offline payment),
-- the Super Admin can override a client's modules/limits, and a client can be suspended. No data is removed.

-- ---------- plans: a configurable catalogue the Super Admin edits without a developer ----------
alter table agency.billing_plans drop constraint if exists billing_plans_amount_paise_check;
alter table agency.billing_plans add constraint billing_plans_amount_paise_check check (amount_paise >= 0); -- ₹0 = free / trial plan
alter table agency.billing_plans add column if not exists tier text not null default 'custom'
  check (tier in ('trial','starter','growth','professional','enterprise','custom'));
alter table agency.billing_plans add column if not exists description text check (char_length(description) <= 500);
alter table agency.billing_plans add column if not exists features jsonb not null default '{}'::jsonb check (jsonb_typeof(features) = 'object');
alter table agency.billing_plans add column if not exists limits jsonb not null default '{}'::jsonb check (jsonb_typeof(limits) = 'object');
alter table agency.billing_plans add column if not exists trial_days int not null default 0 check (trial_days between 0 and 365);
alter table agency.billing_plans add column if not exists grace_days int not null default 7 check (grace_days between 0 and 90);
alter table agency.billing_plans add column if not exists expired_policy text not null default 'read_only' check (expired_policy in ('read_only','locked'));
alter table agency.billing_plans add column if not exists updated_at timestamptz not null default now();
-- Plans created before this migration keep exactly what clients had: the portal's report, traffic, appointments and content.
update agency.billing_plans set features = '{"reports":true,"traffic":true,"appointments":true,"content":true}'::jsonb where features = '{}'::jsonb;
drop trigger if exists billing_plans_touch on agency.billing_plans;
create trigger billing_plans_touch before update on agency.billing_plans for each row execute function agency.touch_updated_at();

-- ---------- subscriptions: Razorpay-managed or assigned by the Super Admin ----------
alter table agency.client_subscriptions drop constraint if exists client_subscriptions_status_check;
alter table agency.client_subscriptions add constraint client_subscriptions_status_check
  check (status in ('created','authenticated','active','pending','halted','cancelled','completed','paused','expired','trialing'));
alter table agency.client_subscriptions add column if not exists source text not null default 'razorpay' check (source in ('razorpay','manual'));
alter table agency.client_subscriptions add column if not exists cancel_at_period_end boolean not null default false;
alter table agency.client_subscriptions add column if not exists created_by uuid references auth.users(id) on delete set null;
create index if not exists client_subscriptions_client_idx on agency.client_subscriptions (client_id, created_at desc);
-- Only the Super Admin decides what a client is subscribed to (webhooks and the scheduler run as the system and are unaffected).
create policy client_subscriptions_owner_insert on agency.client_subscriptions as restrictive for insert to authenticated with check (agency.is_owner());
create policy client_subscriptions_owner_update on agency.client_subscriptions as restrictive for update to authenticated using (agency.is_owner()) with check (agency.is_owner());
create policy client_subscriptions_owner_delete on agency.client_subscriptions as restrictive for delete to authenticated using (agency.is_owner());

-- ---------- per-client overrides (audited Super Admin action) ----------
create table if not exists agency.client_entitlements (
  client_id uuid primary key references agency.clients(id) on delete cascade,
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  features jsonb not null default '{}'::jsonb check (jsonb_typeof(features) = 'object'),
  limits jsonb not null default '{}'::jsonb check (jsonb_typeof(limits) = 'object'),
  expires_at timestamptz,
  note text check (char_length(note) <= 500),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger client_entitlements_touch before update on agency.client_entitlements for each row execute function agency.touch_updated_at();
create trigger client_entitlements_lock_agency before update on agency.client_entitlements for each row execute function agency.lock_agency_id();
create trigger client_entitlements_tenant_refs before insert or update on agency.client_entitlements for each row execute function agency.check_tenant_refs();
alter table agency.client_entitlements enable row level security;
-- Staff can see what a client has; only the Super Admin changes it. Client logins never read this table (the server resolves access).
create policy client_entitlements_select on agency.client_entitlements for select to authenticated using (agency_id = agency.current_agency_id() and agency.is_staff());
create policy client_entitlements_owner_write on agency.client_entitlements for all to authenticated
  using (agency_id = agency.current_agency_id() and agency.is_owner()) with check (agency_id = agency.current_agency_id() and agency.is_owner());
grant select, insert, update, delete on agency.client_entitlements to authenticated;

-- ---------- client suspension (data kept; portal and paid features stop) ----------
alter table agency.clients add column if not exists access_status text not null default 'active' check (access_status in ('active','suspended'));
create or replace function agency.guard_client_access_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Signed-in users other than the Super Admin cannot suspend or reactivate a client. System paths (no JWT) are trusted callers.
  if new.access_status is distinct from old.access_status and auth.uid() is not null and not agency.is_owner() then
    raise exception 'only the Super Admin can suspend or reactivate a client';
  end if;
  return new;
end $$;
revoke all on function agency.guard_client_access_status() from public;
drop trigger if exists clients_access_status_guard on agency.clients;
create trigger clients_access_status_guard before update on agency.clients for each row execute function agency.guard_client_access_status();

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'growthos_app') then
    grant select, insert, update, delete on agency.client_entitlements to growthos_app;
  end if;
end $$;
