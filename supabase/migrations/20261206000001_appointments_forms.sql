-- Appointments/calendar and lead capture forms; fixes Agency Admins being rejected as lead owners/task assignees.
-- Additive only (two new tables); the tenant guard is redefined with the same checks plus the 'admin' role.

create or replace function agency.check_tenant_refs() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(new); ok boolean;
begin
  if r ? 'client_id' and r->>'client_id' is not null then
    select exists(select 1 from agency.clients where id = (r->>'client_id')::uuid and agency_id = new.agency_id) into ok;
    if not ok then raise exception 'client does not belong to this agency'; end if;
  end if;
  if r ? 'lead_id' and r->>'lead_id' is not null then
    select exists(select 1 from agency.leads where id = (r->>'lead_id')::uuid and agency_id = new.agency_id
                  and (r->>'client_id' is null or client_id = (r->>'client_id')::uuid)) into ok;
    if not ok then raise exception 'lead does not belong to this client'; end if;
  end if;
  if r ? 'stage_id' and r->>'stage_id' is not null then
    select exists(select 1 from agency.pipeline_stages where id = (r->>'stage_id')::uuid and client_id = (r->>'client_id')::uuid) into ok;
    if not ok then raise exception 'stage does not belong to this client'; end if;
  end if;
  if r ? 'campaign_id' and r->>'campaign_id' is not null then
    select exists(select 1 from agency.campaigns where id = (r->>'campaign_id')::uuid and client_id = (r->>'client_id')::uuid) into ok;
    if not ok then raise exception 'campaign does not belong to this client'; end if;
  end if;
  if r ? 'conversation_id' and r->>'conversation_id' is not null then
    select exists(select 1 from agency.ai_conversations where id = (r->>'conversation_id')::uuid and agency_id = new.agency_id) into ok;
    if not ok then raise exception 'conversation does not belong to this agency'; end if;
  end if;
  if r ? 'agent_id' and r->>'agent_id' is not null then
    select exists(select 1 from agency.ai_agents where id = (r->>'agent_id')::uuid and agency_id = new.agency_id) into ok;
    if not ok then raise exception 'agent does not belong to this agency'; end if;
  end if;
  if r ? 'automation_id' and r->>'automation_id' is not null then
    select exists(select 1 from agency.automations where id = (r->>'automation_id')::uuid and agency_id = new.agency_id) into ok;
    if not ok then raise exception 'automation does not belong to this agency'; end if;
  end if;
  if r ? 'voice_agent_id' and r->>'voice_agent_id' is not null then
    select exists(select 1 from agency.voice_agents where id = (r->>'voice_agent_id')::uuid and client_id = (r->>'client_id')::uuid) into ok;
    if not ok then raise exception 'voice agent does not belong to this client'; end if;
  end if;
  if r ? 'owner_id' and r->>'owner_id' is not null then
    select exists(select 1 from agency.profiles where id = (r->>'owner_id')::uuid and agency_id = new.agency_id and role in ('owner','admin','member')) into ok;
    if not ok then raise exception 'owner must be a team member of this agency'; end if;
  end if;
  if r ? 'assignee_id' and r->>'assignee_id' is not null then
    select exists(select 1 from agency.profiles where id = (r->>'assignee_id')::uuid and agency_id = new.agency_id and role in ('owner','admin','member')) into ok;
    if not ok then raise exception 'assignee must be a team member of this agency'; end if;
  end if;
  if r ? 'user_id' and r->>'user_id' is not null and TG_TABLE_NAME = 'notifications' then
    select exists(select 1 from agency.profiles where id = (r->>'user_id')::uuid and agency_id = new.agency_id) into ok;
    if not ok then raise exception 'notification user must belong to this agency'; end if;
  end if;
  return new;
end $$;

-- ---------- appointments (test drives, site visits, meetings, calls) ----------
create table if not exists agency.appointments (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid not null references agency.clients(id) on delete cascade,
  lead_id uuid references agency.leads(id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  kind text not null default 'meeting' check (kind in ('meeting','test_drive','site_visit','call','consultation','other')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  location text check (char_length(location) <= 300),
  status text not null default 'scheduled' check (status in ('scheduled','completed','cancelled','no_show')),
  assignee_id uuid references agency.profiles(id) on delete set null,
  notes text check (char_length(notes) <= 2000),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '24 hours')
);
create index if not exists appointments_agency_start_idx on agency.appointments (agency_id, starts_at);
create index if not exists appointments_lead_idx on agency.appointments (lead_id);
create index if not exists appointments_client_start_idx on agency.appointments (client_id, starts_at);
create trigger appointments_touch before update on agency.appointments for each row execute function agency.touch_updated_at();
create trigger appointments_lock_agency before update on agency.appointments for each row execute function agency.lock_agency_id();
create trigger appointments_tenant_refs before insert or update on agency.appointments for each row execute function agency.check_tenant_refs();
alter table agency.appointments enable row level security;
-- Staff manage within their agency; client logins may read their own client's appointments (portal "Upcoming").
create policy appointments_select on agency.appointments for select to authenticated using (
  (agency_id = agency.current_agency_id() and agency.is_staff()) or client_id in (select agency.my_client_ids()));
create policy appointments_insert on agency.appointments for insert to authenticated with check (agency_id = agency.current_agency_id() and agency.is_staff());
create policy appointments_update on agency.appointments for update to authenticated
  using (agency_id = agency.current_agency_id() and agency.is_staff()) with check (agency_id = agency.current_agency_id() and agency.is_staff());
create policy appointments_delete on agency.appointments for delete to authenticated using (agency_id = agency.current_agency_id() and agency.is_admin());
grant select, insert, update, delete on agency.appointments to authenticated;

-- ---------- lead capture forms (hosted form / landing page per client) ----------
create table if not exists agency.lead_forms (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid not null references agency.clients(id) on delete cascade,
  token text not null unique check (token ~ '^[a-f0-9]{32}$'),
  name text not null check (char_length(name) between 1 and 120),
  headline text check (char_length(headline) <= 160),
  intro text check (char_length(intro) <= 1500),
  fields jsonb not null default '[]'::jsonb check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) <= 20),
  button_label text not null default 'Submit' check (char_length(button_label) between 1 and 40),
  thank_you text check (char_length(thank_you) <= 500),
  source text not null default 'website' check (source in ('meta_ads','google_ads','website','whatsapp','walk_in','referral','marketplace','phone_call','instagram','other')),
  ask_whatsapp_consent boolean not null default false,
  ask_call_consent boolean not null default false,
  active boolean not null default true,
  submissions int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists lead_forms_agency_idx on agency.lead_forms (agency_id, client_id);
create trigger lead_forms_touch before update on agency.lead_forms for each row execute function agency.touch_updated_at();
create trigger lead_forms_lock_agency before update on agency.lead_forms for each row execute function agency.lock_agency_id();
create trigger lead_forms_tenant_refs before insert or update on agency.lead_forms for each row execute function agency.check_tenant_refs();
alter table agency.lead_forms enable row level security;
-- Staff only. The public form page reads a form by its unguessable token through the server, never through RLS.
create policy lead_forms_staff on agency.lead_forms for all to authenticated
  using (agency_id = agency.current_agency_id() and agency.is_staff()) with check (agency_id = agency.current_agency_id() and agency.is_staff());
grant select, insert, update, delete on agency.lead_forms to authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'growthos_app') then
    grant select, insert, update, delete on agency.appointments, agency.lead_forms to growthos_app;
  end if;
end $$;
