-- Phase 5 hardening: functions created after the Phase 1 "revoke all on all functions … from public" kept Postgres'
-- default EXECUTE-to-PUBLIC. Not exploitable (anon has no USAGE on schema agency; trigger functions cannot be called
-- directly; the other two check roles themselves), but grants should say exactly who may call what.
revoke all on all functions in schema agency from public, anon;
grant execute on function agency.ai_usage(integer), agency.client_review_post(uuid, text, text) to authenticated;
-- RLS helper functions used inside policies must stay callable by authenticated
grant execute on function agency.current_agency_id(), agency.current_role(), agency.is_staff(), agency.is_owner(),
  agency.is_admin(), agency.my_client_ids(), agency.my_admin_client_ids() to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'growthos_app') then
    grant execute on all functions in schema agency to growthos_app;
  end if;
end $$;
