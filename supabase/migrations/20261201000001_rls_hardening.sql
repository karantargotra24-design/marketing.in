-- RLS hardening from the Phase 3 table-by-table audit (docs/RLS_AUDIT.md). Policy changes only; no data touched.

-- F1 (medium): client-portal logins must not read internal notes, AI assessments, call summaries or voice scripts.
drop policy if exists activities_select on agency.activities;
create policy activities_select on agency.activities for select to authenticated using (agency_id = agency.current_agency_id() and agency.is_staff());
drop policy if exists calls_select on agency.calls;
create policy calls_select on agency.calls for select to authenticated using (agency_id = agency.current_agency_id() and agency.is_staff());
drop policy if exists voice_agents_select on agency.voice_agents;
create policy voice_agents_select on agency.voice_agents for select to authenticated using (agency_id = agency.current_agency_id() and agency.is_staff());

-- F2 (medium): only the owner creates or deletes AI agents (updates were already owner-only).
create policy ai_agents_owner_only_insert on agency.ai_agents as restrictive for insert to authenticated with check (agency.is_owner());
create policy ai_agents_owner_only_delete on agency.ai_agents as restrictive for delete to authenticated using (agency.is_owner());

-- F3 (low): billing plans are owner-managed end to end.
create policy billing_plans_owner_update on agency.billing_plans as restrictive for update to authenticated using (agency.is_owner()) with check (agency.is_owner());
create policy billing_plans_owner_delete on agency.billing_plans as restrictive for delete to authenticated using (agency.is_owner());

-- F4 (low): delivery and automation logs are evidence; members cannot delete or rewrite them.
create policy messages_owner_delete on agency.messages as restrictive for delete to authenticated using (agency.is_owner());
create policy automation_runs_owner_update on agency.automation_runs as restrictive for update to authenticated using (agency.is_owner()) with check (agency.is_owner());
create policy automation_runs_owner_delete on agency.automation_runs as restrictive for delete to authenticated using (agency.is_owner());
