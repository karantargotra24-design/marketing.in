-- WhatsApp Cloud API: settings (test/production mode), shared inbox state (unread, assignment, notes),
-- delivery status history, webhook event log (idempotency + health), message templates and AI reply suggestions
-- that a person must approve before anything is sent.
-- Additive only: new tables, new nullable columns, and one widened check constraint. No data is changed or removed.

-- ---------- per-agency WhatsApp settings ----------
create table if not exists agency.whatsapp_settings (
  agency_id uuid primary key references agency.agencies(id) on delete cascade,
  -- 'test': messages only to the allow-listed test recipients, automations never send. 'production': normal rules.
  mode text not null default 'test' check (mode in ('test','production')),
  test_recipients text[] not null default '{}' check (cardinality(test_recipients) <= 10),
  waba_id text check (waba_id ~ '^[0-9]{5,30}$'),
  production_approved_by uuid references auth.users(id) on delete set null,
  production_approved_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger whatsapp_settings_touch before update on agency.whatsapp_settings for each row execute function agency.touch_updated_at();
create trigger whatsapp_settings_lock_agency before update on agency.whatsapp_settings for each row execute function agency.lock_agency_id();
alter table agency.whatsapp_settings enable row level security;
create policy whatsapp_settings_select on agency.whatsapp_settings for select to authenticated using (agency_id = agency.current_agency_id() and agency.is_staff());
create policy whatsapp_settings_owner_write on agency.whatsapp_settings for all to authenticated
  using (agency_id = agency.current_agency_id() and agency.is_owner()) with check (agency_id = agency.current_agency_id() and agency.is_owner());

-- ---------- conversation state per lead (shared inbox) ----------
create table if not exists agency.conversation_state (
  lead_id uuid primary key references agency.leads(id) on delete cascade,
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid references agency.clients(id) on delete cascade,
  assigned_to uuid references auth.users(id) on delete set null,
  status text not null default 'open' check (status in ('open','closed')),
  last_read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists conversation_state_agency_idx on agency.conversation_state (agency_id, assigned_to);

create table if not exists agency.conversation_notes (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid references agency.clients(id) on delete cascade,
  lead_id uuid not null references agency.leads(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists conversation_notes_lead_idx on agency.conversation_notes (lead_id, created_at);

-- ---------- delivery status history (every status Meta reports, in arrival order) ----------
create table if not exists agency.message_status_events (
  id bigint generated always as identity primary key,
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  message_id uuid not null references agency.messages(id) on delete cascade,
  status text not null check (status in ('sent','delivered','read','failed','deleted','warning')),
  error text check (char_length(error) <= 500),
  occurred_at timestamptz,
  created_at timestamptz not null default now(),
  unique (message_id, status)
);

-- ---------- webhook event log: payload-level idempotency and health (no message text stored) ----------
create table if not exists agency.webhook_events (
  id bigint generated always as identity primary key,
  agency_id uuid references agency.agencies(id) on delete cascade,
  provider text not null check (provider in ('whatsapp')),
  event_key text not null check (char_length(event_key) = 64),
  outcome text not null check (outcome in ('received','processed','duplicate','rejected','error')),
  summary jsonb not null default '{}'::jsonb,
  error text check (char_length(error) <= 500),
  received_at timestamptz not null default now(),
  processed_at timestamptz
);
create unique index if not exists webhook_events_key on agency.webhook_events (provider, event_key) where outcome <> 'rejected';
create index if not exists webhook_events_time on agency.webhook_events (provider, received_at desc);

-- ---------- message templates mirrored from WhatsApp Manager ----------
create table if not exists agency.whatsapp_templates (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  name text not null check (name ~ '^[a-z0-9_]+$' and char_length(name) <= 512),
  language text not null check (char_length(language) <= 15),
  category text check (char_length(category) <= 40),
  status text not null check (char_length(status) <= 40),
  body text check (char_length(body) <= 2000),
  components jsonb not null default '[]'::jsonb,
  synced_at timestamptz not null default now(),
  unique (agency_id, name, language)
);

-- ---------- AI reply suggestions: drafted by AI, sent only after a person approves ----------
create table if not exists agency.ai_reply_suggestions (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agency.agencies(id) on delete cascade,
  client_id uuid references agency.clients(id) on delete cascade,
  lead_id uuid not null references agency.leads(id) on delete cascade,
  for_message_id uuid references agency.messages(id) on delete set null,
  body text not null check (char_length(body) between 1 and 4096),
  model text check (char_length(model) <= 120),
  status text not null default 'pending' check (status in ('pending','sent','rejected','failed','escalated')),
  detail text check (char_length(detail) <= 500),
  created_by uuid references auth.users(id) on delete set null,
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists ai_reply_suggestions_lead_idx on agency.ai_reply_suggestions (lead_id, created_at desc);

-- ---------- messages: media details for inbound images/documents/audio (stored as Meta media id, not downloaded) ----------
alter table agency.messages add column if not exists media_type text check (char_length(media_type) <= 20);
alter table agency.messages add column if not exists media_id text check (char_length(media_id) <= 100);

-- ---------- automations: new trigger for inbound WhatsApp messages ----------
alter table agency.automations drop constraint if exists automations_trigger_check;
alter table agency.automations add constraint automations_trigger_check
  check (trigger in ('lead.created','lead.stage_changed','call.logged','lead.stale','task.overdue','whatsapp.received'));

-- ---------- guards, RLS, grants ----------
do $$
declare t text;
begin
  foreach t in array array['conversation_state','conversation_notes','ai_reply_suggestions'] loop
    execute format('create trigger %I before insert or update on agency.%I for each row execute function agency.check_tenant_refs()', t || '_tenant_refs', t);
    execute format('create trigger %I before update on agency.%I for each row execute function agency.lock_agency_id()', t || '_lock_agency', t);
  end loop;
  foreach t in array array['conversation_state','conversation_notes','ai_reply_suggestions','message_status_events'] loop
    execute format('alter table agency.%I enable row level security', t);
    execute format($p$create policy %I on agency.%I for all to authenticated using (agency_id = agency.current_agency_id() and agency.is_staff())
      with check (agency_id = agency.current_agency_id() and agency.is_staff())$p$, t || '_staff', t);
  end loop;
end $$;
create trigger conversation_state_touch before update on agency.conversation_state for each row execute function agency.touch_updated_at();

alter table agency.whatsapp_templates enable row level security;
create policy whatsapp_templates_select on agency.whatsapp_templates for select to authenticated using (agency_id = agency.current_agency_id() and agency.is_staff());
create policy whatsapp_templates_owner_write on agency.whatsapp_templates for all to authenticated
  using (agency_id = agency.current_agency_id() and agency.is_owner()) with check (agency_id = agency.current_agency_id() and agency.is_owner());

-- Webhook log: written by the server only; the Super Admin can read it (no message text is stored).
alter table agency.webhook_events enable row level security;
create policy webhook_events_owner_read on agency.webhook_events for select to authenticated
  using (agency.is_owner() and (agency_id is null or agency_id = agency.current_agency_id()));

grant select, insert, update, delete on agency.whatsapp_settings, agency.conversation_state, agency.conversation_notes,
  agency.ai_reply_suggestions, agency.whatsapp_templates, agency.message_status_events to authenticated;
grant select on agency.webhook_events to authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'growthos_app') then
    grant select, insert, update, delete on agency.whatsapp_settings, agency.conversation_state, agency.conversation_notes,
      agency.ai_reply_suggestions, agency.whatsapp_templates, agency.message_status_events, agency.webhook_events to growthos_app;
    grant usage, select on all sequences in schema agency to growthos_app;
  end if;
end $$;
