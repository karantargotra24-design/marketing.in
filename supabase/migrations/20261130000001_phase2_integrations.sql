-- Phase 2: messaging (WhatsApp/email) with consent, live ad insights, billing (Razorpay),
-- voice provider fields, sync/job monitoring and error logging. Additive only.

-- ---------- consent & channel state on leads ----------
alter table agency.leads add column if not exists whatsapp_opt_in boolean not null default false;
alter table agency.leads add column if not exists whatsapp_opt_in_source text check (char_length(whatsapp_opt_in_source) <= 120);
alter table agency.leads add column if not exists whatsapp_opted_out_at timestamptz;
alter table agency.leads add column if not exists last_inbound_whatsapp_at timestamptz;
alter table agency.leads add column if not exists email_opted_out_at timestamptz;
alter table agency.leads add column if not exists call_consent boolean not null default false;
create index if not exists leads_phone_idx on agency.leads (agency_id, right(regexp_replace(coalesce(phone,''), '\D', '', 'g'), 10));

-- ---------- per-client integration mapping ----------
alter table agency.clients add column if not exists meta_ad_account_id text check (meta_ad_account_id ~ '^act_[0-9]{5,20}$');
alter table agency.clients add column if not exists google_ads_customer_id text check (google_ads_customer_id ~ '^[0-9]{10}$');
alter table agency.clients add column if not exists portal_requires_subscription boolean not null default false;
grant select (meta_ad_account_id, google_ads_customer_id, portal_requires_subscription) on agency.clients to authenticated;

-- ---------- messages (WhatsApp + email), inbound and outbound ----------
create table agency.messages (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid references agency.clients(id) on delete cascade,
  lead_id uuid references agency.leads(id) on delete set null,
  channel text not null check (channel in ('whatsapp','email')),
  direction text not null check (direction in ('inbound','outbound')),
  kind text not null check (kind in ('template','text','email','media','other')),
  to_addr text check (char_length(to_addr) <= 254),
  from_addr text check (char_length(from_addr) <= 254),
  template text check (char_length(template) <= 120),
  body text check (char_length(body) <= 8000),
  provider_message_id text unique,
  status text not null check (status in ('queued','sent','delivered','read','failed','received','bounced','complained','skipped')),
  error text check (char_length(error) <= 1000),
  triggered_by text not null default 'user' check (triggered_by in ('user','automation','system','contact')),
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on agency.messages (agency_id, created_at desc);
create index on agency.messages (lead_id, created_at);

-- ---------- live ad insights (campaign / ad set / ad, per day) ----------
alter table agency.campaigns add column if not exists last_synced_at timestamptz;
create unique index if not exists campaigns_external_uq on agency.campaigns (client_id, platform, external_id) where external_id is not null;

create table agency.ad_insights (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid not null references agency.clients(id) on delete cascade,
  campaign_id uuid references agency.campaigns(id) on delete cascade,
  platform text not null check (platform in ('meta','google')),
  level text not null check (level in ('campaign','adset','ad')),
  external_id text not null check (char_length(external_id) <= 64),
  parent_external_id text check (char_length(parent_external_id) <= 64),
  name text not null check (char_length(name) <= 300),
  date date not null,
  spend numeric(12,2) not null default 0, impressions bigint not null default 0, clicks bigint not null default 0,
  leads int not null default 0, conversions numeric(12,2) not null default 0, revenue numeric(14,2) not null default 0,
  unique (client_id, platform, level, external_id, date)
);
create index on agency.ad_insights (client_id, level, date);

create table agency.sync_runs (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid references agency.clients(id) on delete cascade,
  provider text not null check (provider in ('meta','google')),
  status text not null check (status in ('running','success','failed','skipped')),
  rows int not null default 0,
  error text check (char_length(error) <= 1000),
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index on agency.sync_runs (agency_id, started_at desc);

-- ---------- billing (Razorpay) ----------
create table agency.billing_plans (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  amount_paise bigint not null check (amount_paise >= 100),
  period text not null check (period in ('monthly','quarterly','yearly')),
  razorpay_plan_id text unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table agency.client_subscriptions (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid not null references agency.clients(id) on delete cascade,
  plan_id uuid not null references agency.billing_plans(id) on delete restrict,
  razorpay_subscription_id text unique,
  status text not null default 'created' check (status in ('created','authenticated','active','pending','halted','cancelled','completed','paused','expired')),
  short_url text, current_end timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table agency.invoices (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid not null references agency.clients(id) on delete cascade,
  description text not null check (char_length(description) between 1 and 300),
  amount_paise bigint not null check (amount_paise >= 100),
  status text not null default 'draft' check (status in ('draft','issued','paid','partially_paid','cancelled','expired','failed')),
  razorpay_payment_link_id text unique,
  short_url text, due_date date, paid_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table agency.billing_events (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agency.agencies(id) on delete cascade,
  provider_event_id text not null unique,
  event text not null,
  payload jsonb not null,
  result text,
  created_at timestamptz not null default now()
);

-- ---------- voice provider fields on calls ----------
alter table agency.calls add column if not exists provider text check (provider in ('manual','elevenlabs'));
alter table agency.calls add column if not exists provider_call_id text unique;
alter table agency.calls add column if not exists transcript text check (char_length(transcript) <= 100000);
alter table agency.calls add column if not exists recording_url text check (char_length(recording_url) <= 1000);
alter table agency.voice_agents add column if not exists provider_agent_id text check (char_length(provider_agent_id) <= 120);
alter table agency.calls drop constraint if exists calls_status_check;
alter table agency.calls add constraint calls_status_check check (status in ('queued','in_progress','completed','no_answer','busy','failed','voicemail'));

-- ---------- monitoring ----------
create table agency.job_runs (
  id bigint generated always as identity primary key,
  job text not null check (char_length(job) <= 60),
  status text not null check (status in ('success','failed')),
  detail jsonb not null default '{}'::jsonb,
  error text check (char_length(error) <= 2000),
  duration_ms int,
  created_at timestamptz not null default now()
);
create index on agency.job_runs (job, created_at desc);
create table agency.error_events (
  id bigint generated always as identity primary key,
  agency_id uuid references agency.agencies(id) on delete cascade,
  source text not null check (char_length(source) <= 80),
  message text not null check (char_length(message) <= 2000),
  context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on agency.error_events (created_at desc);

-- ---------- triggers ----------
create trigger messages_touch before update on agency.messages for each row execute function agency.touch_updated_at();
create trigger client_subscriptions_touch before update on agency.client_subscriptions for each row execute function agency.touch_updated_at();
create trigger invoices_touch before update on agency.invoices for each row execute function agency.touch_updated_at();
do $$
declare t text;
begin
  foreach t in array array['messages','ad_insights','sync_runs','client_subscriptions','invoices'] loop
    execute format('create trigger %I before insert or update on agency.%I for each row execute function agency.check_tenant_refs()', t || '_tenant_refs', t);
    execute format('create trigger %I before update on agency.%I for each row execute function agency.lock_agency_id()', t || '_lock_agency', t);
  end loop;
end $$;

-- ---------- RLS ----------
do $$
declare t text;
begin
  -- staff-only operational tables
  foreach t in array array['messages','sync_runs','billing_plans'] loop
    execute format('alter table agency.%I enable row level security', t);
    execute format($p$create policy %I on agency.%I for all to authenticated using (agency_id = agency.current_agency_id() and agency.is_staff())
      with check (agency_id = agency.current_agency_id() and agency.is_staff())$p$, t || '_staff', t);
  end loop;
  -- client-readable tables (client portal sees its own ads / billing)
  foreach t in array array['ad_insights','client_subscriptions','invoices'] loop
    execute format('alter table agency.%I enable row level security', t);
    execute format($p$create policy %I on agency.%I for select to authenticated using (
      (agency_id = agency.current_agency_id() and agency.is_staff()) or client_id in (select agency.my_client_ids()))$p$, t || '_select', t);
    execute format($p$create policy %I on agency.%I for all to authenticated using (agency_id = agency.current_agency_id() and agency.is_staff())
      with check (agency_id = agency.current_agency_id() and agency.is_staff())$p$, t || '_staff_write', t);
  end loop;
end $$;
-- Billing plans are owner-managed.
create policy billing_plans_owner_write on agency.billing_plans as restrictive for insert to authenticated with check (agency.is_owner());
alter table agency.billing_events enable row level security;
create policy billing_events_owner_read on agency.billing_events for select to authenticated using (agency_id = agency.current_agency_id() and agency.is_owner());
alter table agency.job_runs enable row level security;
create policy job_runs_owner_read on agency.job_runs for select to authenticated using (agency.is_owner());
alter table agency.error_events enable row level security;
create policy error_events_owner_read on agency.error_events for select to authenticated
  using (agency.is_owner() and (agency_id is null or agency_id = agency.current_agency_id()));

-- AI usage for the owner, aggregated across the agency without exposing message text.
create function agency.ai_usage(p_days int) returns table (day date, replies bigint, errors bigint, tokens_in bigint, tokens_out bigint)
language sql stable security definer set search_path = '' as $$
  select (m.created_at at time zone 'Asia/Kolkata')::date as day,
         count(*) filter (where m.role = 'assistant'), count(*) filter (where m.role = 'error'),
         coalesce(sum(m.tokens_in), 0), coalesce(sum(m.tokens_out), 0)
    from agency.ai_messages m
   where agency.is_owner() and m.agency_id = agency.current_agency_id()
     and m.created_at > now() - make_interval(days => least(greatest(p_days, 1), 365))
   group by 1 order by 1
$$;

grant select, insert, update, delete on agency.messages, agency.sync_runs, agency.billing_plans, agency.ad_insights,
  agency.client_subscriptions, agency.invoices to authenticated;
grant select on agency.billing_events, agency.job_runs, agency.error_events to authenticated;
grant execute on function agency.ai_usage(int) to authenticated;

-- Subscriptions may only use a plan of the same agency.
create function agency.check_plan_agency() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from agency.billing_plans where id = new.plan_id and agency_id = new.agency_id) then
    raise exception 'plan does not belong to this agency';
  end if;
  return new;
end $$;
create trigger client_subscriptions_plan before insert or update on agency.client_subscriptions for each row execute function agency.check_plan_agency();
