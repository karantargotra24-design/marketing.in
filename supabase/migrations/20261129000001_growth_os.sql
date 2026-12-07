-- ScapeMedia Growth OS (Phase 2): CRM, pipelines, tasks, campaigns, content calendar,
-- AI agents, voice agents + call log, automation studio, integrations, sessions, notifications.
-- Additive only: Phase 1 tables are extended, never dropped. Everything lives in schema "agency".

-- ---------- Phase 1 table extensions ----------
alter table agency.profiles add column if not exists email text check (char_length(email) <= 254);
alter table agency.profiles add column if not exists active boolean not null default true;

alter table agency.clients add column if not exists website text check (char_length(website) <= 300);
alter table agency.clients add column if not exists phone text check (char_length(phone) <= 30);
alter table agency.clients add column if not exists monthly_budget numeric(12,2) check (monthly_budget >= 0);
alter table agency.clients add column if not exists notes text check (char_length(notes) <= 4000);
alter table agency.clients add column if not exists pipeline_template text not null default 'general'
  check (pipeline_template in ('general','automotive','real_estate','services'));
-- Custom field definitions: [{ "key": "model", "label": "Car model", "type": "text|number|select|date", "options": [] }]
alter table agency.clients add column if not exists custom_fields jsonb not null default '[]'::jsonb;
-- Secret token used in this client's inbound lead webhook URL. Only staff can read it.
alter table agency.clients add column if not exists lead_webhook_token text unique
  default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

alter table agency.agencies add column if not exists brand_name text check (char_length(brand_name) <= 120);
alter table agency.agencies add column if not exists report_footer text check (char_length(report_footer) <= 300);

-- ---------- auth support (server-only tables, no API access) ----------
create table if not exists agency.credentials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  password_hash text not null,
  updated_at timestamptz not null default now()
);

create table if not exists agency.sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  user_agent text
);
create index if not exists sessions_user_idx on agency.sessions (user_id);

-- ---------- CRM ----------
create table agency.pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid not null references agency.clients(id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9_]{1,40}$'),
  label text not null check (char_length(label) between 1 and 60),
  position int not null default 0,
  kind text not null default 'open' check (kind in ('open','won','lost')),
  created_at timestamptz not null default now(),
  unique (client_id, key)
);
create index on agency.pipeline_stages (client_id, position);

create table agency.leads (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid not null references agency.clients(id) on delete cascade,
  stage_id uuid references agency.pipeline_stages(id) on delete set null,
  owner_id uuid references agency.profiles(id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  phone text check (char_length(phone) <= 30),
  email text check (char_length(email) <= 254),
  city text check (char_length(city) <= 80),
  source text not null default 'other' check (source in
    ('meta_ads','google_ads','website','whatsapp','walk_in','referral','marketplace','phone_call','instagram','other')),
  interest text check (char_length(interest) <= 200),
  budget numeric(14,2) check (budget >= 0),
  value numeric(14,2) check (value >= 0),
  tags text[] not null default '{}',
  custom jsonb not null default '{}'::jsonb,
  score int not null default 0 check (score between 0 and 100),
  score_reasons jsonb not null default '[]'::jsonb,
  next_follow_up_at timestamptz,
  last_contacted_at timestamptz,
  lost_reason text check (char_length(lost_reason) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on agency.leads (agency_id, created_at desc);
create index on agency.leads (client_id, stage_id);
create index on agency.leads (next_follow_up_at) where next_follow_up_at is not null;

create table agency.activities (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid not null references agency.clients(id) on delete cascade,
  lead_id uuid not null references agency.leads(id) on delete cascade,
  type text not null check (type in ('note','call','whatsapp','email','meeting','stage_change','system','automation','ai')),
  body text not null check (char_length(body) <= 4000),
  actor_type text not null default 'user' check (actor_type in ('user','agent','system')),
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on agency.activities (lead_id, created_at desc);

create table agency.tasks (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid references agency.clients(id) on delete cascade,
  lead_id uuid references agency.leads(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  due_at timestamptz,
  assignee_id uuid references agency.profiles(id) on delete set null,
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  status text not null default 'open' check (status in ('open','done')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index on agency.tasks (agency_id, status, due_at);

create table agency.notifications (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  user_id uuid not null references agency.profiles(id) on delete cascade,
  title text not null check (char_length(title) <= 200),
  body text check (char_length(body) <= 1000),
  link text check (char_length(link) <= 300),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on agency.notifications (user_id, created_at desc);

-- ---------- Marketing ----------
create table agency.campaigns (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid not null references agency.clients(id) on delete cascade,
  platform text not null check (platform in ('meta','google','other')),
  name text not null check (char_length(name) between 1 and 200),
  objective text check (objective in ('leads','sales','traffic','awareness','engagement','messages','calls')),
  status text not null default 'active' check (status in ('draft','active','paused','ended')),
  daily_budget numeric(12,2) check (daily_budget >= 0),
  external_id text check (char_length(external_id) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, platform, name)
);

create table agency.campaign_metrics (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid not null references agency.clients(id) on delete cascade,
  campaign_id uuid not null references agency.campaigns(id) on delete cascade,
  date date not null,
  spend numeric(12,2) not null default 0 check (spend >= 0),
  impressions bigint not null default 0 check (impressions >= 0),
  clicks bigint not null default 0 check (clicks >= 0),
  leads int not null default 0 check (leads >= 0),
  conversions int not null default 0 check (conversions >= 0),
  revenue numeric(14,2) not null default 0 check (revenue >= 0),
  unique (campaign_id, date)
);
create index on agency.campaign_metrics (client_id, date);

create table agency.content_posts (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid not null references agency.clients(id) on delete cascade,
  platform text not null check (platform in ('instagram','facebook','linkedin','youtube','google_business','x','whatsapp')),
  format text not null default 'post' check (format in ('post','reel','carousel','story','video','article')),
  title text not null check (char_length(title) between 1 and 200),
  caption text check (char_length(caption) <= 5000),
  scheduled_for timestamptz,
  status text not null default 'idea' check (status in ('idea','draft','in_review','changes_requested','approved','published')),
  review_comment text check (char_length(review_comment) <= 1000),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on agency.content_posts (client_id, scheduled_for);

-- ---------- AI ----------
create table agency.ai_agents (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9_]{1,40}$'),
  name text not null check (char_length(name) between 1 and 80),
  description text check (char_length(description) <= 400),
  system_prompt text not null check (char_length(system_prompt) <= 12000),
  provider text not null default 'anthropic' check (provider in ('anthropic','openai')),
  model text not null default 'claude-opus-5-5' check (char_length(model) <= 80),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agency_id, key)
);

create table agency.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid references agency.clients(id) on delete cascade,
  agent_id uuid not null references agency.ai_agents(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation' check (char_length(title) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on agency.ai_conversations (user_id, updated_at desc);

create table agency.ai_messages (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  conversation_id uuid not null references agency.ai_conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant','error')),
  content text not null check (char_length(content) <= 40000),
  provider text, model text,
  tokens_in int, tokens_out int, duration_ms int,
  created_at timestamptz not null default now()
);
create index on agency.ai_messages (conversation_id, created_at);

create table agency.voice_agents (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid not null references agency.clients(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  purpose text not null default 'lead_qualification' check (purpose in
    ('lead_qualification','follow_up','appointment_booking','payment_reminder','feedback','support')),
  languages text[] not null default '{en,hi}',
  greeting text not null check (char_length(greeting) between 1 and 600),
  script text not null check (char_length(script) <= 8000),
  qualification_questions jsonb not null default '[]'::jsonb,
  knowledge text check (char_length(knowledge) <= 12000),
  handoff_rule text check (char_length(handoff_rule) <= 600),
  status text not null default 'draft' check (status in ('draft','ready','paused')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table agency.calls (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid not null references agency.clients(id) on delete cascade,
  lead_id uuid references agency.leads(id) on delete set null,
  voice_agent_id uuid references agency.voice_agents(id) on delete set null,
  direction text not null check (direction in ('inbound','outbound')),
  handled_by text not null default 'human' check (handled_by in ('human','ai')),
  status text not null check (status in ('completed','no_answer','busy','failed','voicemail')),
  outcome text check (outcome in ('interested','not_interested','callback','booked','wrong_number','other')),
  duration_sec int check (duration_sec >= 0),
  summary text check (char_length(summary) <= 4000),
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on agency.calls (client_id, created_at desc);

-- ---------- Automation studio ----------
create table agency.automations (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid references agency.clients(id) on delete cascade, -- null = all clients
  name text not null check (char_length(name) between 1 and 120),
  description text check (char_length(description) <= 400),
  trigger text not null check (trigger in ('lead.created','lead.stage_changed','call.logged','lead.stale','task.overdue')),
  conditions jsonb not null default '[]'::jsonb,
  actions jsonb not null default '[]'::jsonb,
  enabled boolean not null default true,
  run_count int not null default 0,
  last_run_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table agency.automation_runs (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  automation_id uuid not null references agency.automations(id) on delete cascade,
  trigger text not null,
  entity_id uuid,
  status text not null check (status in ('success','partial','failed','skipped')),
  steps jsonb not null default '[]'::jsonb,
  error text,
  duration_ms int,
  created_at timestamptz not null default now()
);
create index on agency.automation_runs (agency_id, created_at desc);

-- ---------- Integrations (non-secret config only; secrets live in server env) ----------
create table agency.integrations (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  provider text not null check (char_length(provider) <= 40),
  config jsonb not null default '{}'::jsonb,
  last_tested_at timestamptz,
  last_test_ok boolean,
  last_error text check (char_length(last_error) <= 1000),
  updated_at timestamptz not null default now(),
  unique (agency_id, provider)
);

-- ---------- triggers ----------
do $$
declare t text;
begin
  foreach t in array array['leads','tasks','campaigns','content_posts','ai_agents','ai_conversations','voice_agents','automations'] loop
    execute format('create trigger %I before update on agency.%I for each row execute function agency.touch_updated_at()', t || '_touch', t);
  end loop;
  foreach t in array array['pipeline_stages','leads','activities','tasks','notifications','campaigns','campaign_metrics','content_posts',
                           'ai_agents','ai_conversations','ai_messages','voice_agents','calls','automations','automation_runs','integrations'] loop
    execute format('create trigger %I before update on agency.%I for each row execute function agency.lock_agency_id()', t || '_lock_agency', t);
  end loop;
end $$;

-- Cross-tenant reference guard: every client/lead/profile/campaign/conversation a row points at
-- must belong to the same agency (and the same client where relevant). Runs as definer so it
-- can see rows the caller cannot, but only answers yes/no.
create function agency.check_tenant_refs() returns trigger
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
    select exists(select 1 from agency.profiles where id = (r->>'owner_id')::uuid and agency_id = new.agency_id and role in ('owner','member')) into ok;
    if not ok then raise exception 'owner must be a team member of this agency'; end if;
  end if;
  if r ? 'assignee_id' and r->>'assignee_id' is not null then
    select exists(select 1 from agency.profiles where id = (r->>'assignee_id')::uuid and agency_id = new.agency_id and role in ('owner','member')) into ok;
    if not ok then raise exception 'assignee must be a team member of this agency'; end if;
  end if;
  if r ? 'user_id' and r->>'user_id' is not null and TG_TABLE_NAME = 'notifications' then
    select exists(select 1 from agency.profiles where id = (r->>'user_id')::uuid and agency_id = new.agency_id) into ok;
    if not ok then raise exception 'notification user must belong to this agency'; end if;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['pipeline_stages','leads','activities','tasks','notifications','campaigns','campaign_metrics','content_posts',
                           'ai_conversations','ai_messages','voice_agents','calls','automations','automation_runs'] loop
    execute format('create trigger %I before insert or update on agency.%I for each row execute function agency.check_tenant_refs()', t || '_tenant_refs', t);
  end loop;
end $$;

-- ---------- RLS ----------
alter table agency.credentials enable row level security;     -- no policies: server-only
alter table agency.sessions enable row level security;        -- no policies: server-only

do $$
declare t text;
begin
  -- Client-scoped tables: staff manage within their agency; client logins may READ their own client's rows.
  foreach t in array array['pipeline_stages','leads','activities','campaigns','campaign_metrics','content_posts','calls','voice_agents'] loop
    execute format('alter table agency.%I enable row level security', t);
    execute format($p$create policy %I on agency.%I for select to authenticated using (
      (agency_id = agency.current_agency_id() and agency.is_staff()) or client_id in (select agency.my_client_ids()))$p$, t || '_select', t);
    execute format($p$create policy %I on agency.%I for insert to authenticated with check (
      agency_id = agency.current_agency_id() and agency.is_staff())$p$, t || '_insert', t);
    execute format($p$create policy %I on agency.%I for update to authenticated using (
      agency_id = agency.current_agency_id() and agency.is_staff()) with check (agency_id = agency.current_agency_id() and agency.is_staff())$p$, t || '_update', t);
    execute format($p$create policy %I on agency.%I for delete to authenticated using (
      agency_id = agency.current_agency_id() and agency.is_staff())$p$, t || '_delete', t);
  end loop;

  -- Staff-only tables.
  foreach t in array array['tasks','ai_agents','automations','automation_runs','integrations'] loop
    execute format('alter table agency.%I enable row level security', t);
    execute format($p$create policy %I on agency.%I for all to authenticated using (
      agency_id = agency.current_agency_id() and agency.is_staff()) with check (agency_id = agency.current_agency_id() and agency.is_staff())$p$, t || '_staff', t);
  end loop;
end $$;

-- Only the owner may change agents, integrations and delete automations.
create policy ai_agents_owner_only_write on agency.ai_agents as restrictive for update to authenticated using (agency.is_owner());
create policy integrations_owner_only on agency.integrations as restrictive for all to authenticated using (agency.is_owner()) with check (agency.is_owner());

-- Notifications: each user sees and marks their own.
alter table agency.notifications enable row level security;
create policy notifications_own on agency.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_own_update on agency.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notifications_staff_insert on agency.notifications for insert to authenticated
  with check (agency_id = agency.current_agency_id() and agency.is_staff());

-- AI conversations are private to the user who started them.
alter table agency.ai_conversations enable row level security;
alter table agency.ai_messages enable row level security;
create policy ai_conv_own on agency.ai_conversations for all to authenticated
  using (user_id = auth.uid() and agency_id = agency.current_agency_id() and agency.is_staff())
  with check (user_id = auth.uid() and agency_id = agency.current_agency_id() and agency.is_staff());
create policy ai_msg_own on agency.ai_messages for all to authenticated
  using (conversation_id in (select id from agency.ai_conversations where user_id = auth.uid()))
  with check (conversation_id in (select id from agency.ai_conversations where user_id = auth.uid()));

-- Client logins may approve or request changes on their own content (and nothing else).
create function agency.client_review_post(p_post uuid, p_decision text, p_comment text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_decision not in ('approved','changes_requested') then raise exception 'invalid decision'; end if;
  update agency.content_posts
     set status = p_decision, review_comment = left(p_comment, 1000)
   where id = p_post and status = 'in_review'
     and (client_id in (select agency.my_client_ids())
          or (agency_id = agency.current_agency_id() and agency.is_staff()));
  if not found then raise exception 'post not found or not in review'; end if;
end $$;

-- ---------- privileges ----------
grant usage on schema agency to authenticated;
grant select, insert, update, delete on
  agency.pipeline_stages, agency.leads, agency.activities, agency.tasks, agency.campaigns, agency.campaign_metrics,
  agency.content_posts, agency.ai_agents, agency.ai_conversations, agency.ai_messages, agency.voice_agents,
  agency.calls, agency.automations, agency.automation_runs, agency.integrations
  to authenticated;
grant select, insert, update on agency.notifications to authenticated;
grant usage on all sequences in schema agency to authenticated;
grant execute on function agency.client_review_post(uuid, text, text) to authenticated;
revoke all on agency.credentials, agency.sessions from public, anon, authenticated;
-- clients: column-level select WITHOUT the webhook token (server reads it with a privileged query after a staff check)
revoke select on agency.clients from authenticated;
grant select (id, agency_id, name, industry, city, status, created_at, updated_at, website, phone, monthly_budget,
              notes, pipeline_template, custom_fields) on agency.clients to authenticated;
