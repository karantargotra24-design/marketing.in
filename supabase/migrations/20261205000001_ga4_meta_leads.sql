-- GA4 traffic in client reports + Meta Lead Ads retrieval. Additive only: new nullable columns and one new table.

-- Per-client mapping (not secret: IDs only)
alter table agency.clients add column if not exists ga4_property_id text check (ga4_property_id ~ '^[0-9]{6,12}$');
alter table agency.clients add column if not exists meta_page_id text check (meta_page_id ~ '^[0-9]{5,25}$');
grant select (ga4_property_id, meta_page_id) on agency.clients to authenticated;
-- A Facebook Page delivers its leads to exactly one client workspace.
create unique index if not exists clients_meta_page_unique on agency.clients (meta_page_id) where meta_page_id is not null;

-- Meta Lead Ads events: one row per leadgen id, so webhook retries never create duplicate leads.
create table if not exists agency.meta_lead_events (
  leadgen_id text primary key check (char_length(leadgen_id) <= 40),
  agency_id uuid references agency.agencies(id) on delete cascade,
  client_id uuid references agency.clients(id) on delete cascade,
  page_id text check (char_length(page_id) <= 40),
  form_id text check (char_length(form_id) <= 40),
  lead_id uuid references agency.leads(id) on delete set null,
  status text not null check (status in ('received','created','duplicate','unmapped','failed')),
  error text check (char_length(error) <= 500),
  received_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists meta_lead_events_agency_idx on agency.meta_lead_events (agency_id, received_at desc);
alter table agency.meta_lead_events enable row level security;
create policy meta_lead_events_staff_read on agency.meta_lead_events for select to authenticated
  using (agency_id = agency.current_agency_id() and agency.is_staff());
grant select on agency.meta_lead_events to authenticated;

-- The least-privilege app login (supabase/roles/growthos_app.sql) only received grants on tables that existed when it was
-- created; grant the new table explicitly where that login exists (staging/production). Same privileges as other tables.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'growthos_app') then
    grant select, insert, update, delete on agency.meta_lead_events to growthos_app;
  end if;
end $$;
