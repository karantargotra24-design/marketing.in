-- Phase 2 isolation test (messages, ad insights, billing, monitoring, AI usage). Always rolls back.
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  a_owner uuid := gen_random_uuid(); a_member uuid := gen_random_uuid(); a_cl uuid := gen_random_uuid(); b_owner uuid := gen_random_uuid();
  a_c1 uuid := gen_random_uuid(); a_c2 uuid := gen_random_uuid(); b_c1 uuid := gen_random_uuid();
  a_plan uuid := gen_random_uuid(); b_plan uuid := gen_random_uuid(); a_agent uuid := gen_random_uuid(); a_conv uuid := gen_random_uuid();
  n int;
begin
  insert into auth.users (id, email, aud, role) values (a_owner,'p2ao@t.invalid','authenticated','authenticated'),(a_member,'p2am@t.invalid','authenticated','authenticated'),
    (a_cl,'p2ac@t.invalid','authenticated','authenticated'),(b_owner,'p2bo@t.invalid','authenticated','authenticated');
  insert into agency.agencies (id,name) values (a,'A'),(b,'B');
  insert into agency.profiles (id,agency_id,role) values (a_owner,a,'owner'),(a_member,a,'member'),(a_cl,a,'client'),(b_owner,b,'owner');
  insert into agency.clients (id,agency_id,name) values (a_c1,a,'A1'),(a_c2,a,'A2'),(b_c1,b,'B1');
  insert into agency.client_users (user_id,client_id,agency_id) values (a_cl,a_c1,a);
  insert into agency.messages (agency_id,client_id,channel,direction,kind,status) values (a,a_c1,'whatsapp','outbound','template','sent'),(b,b_c1,'email','outbound','email','sent');
  insert into agency.ad_insights (agency_id,client_id,platform,level,external_id,name,date) values (a,a_c1,'meta','ad','1','x',current_date),(a,a_c2,'meta','ad','2','y',current_date),(b,b_c1,'meta','ad','3','z',current_date);
  insert into agency.billing_plans (id,agency_id,name,amount_paise,period) values (a_plan,a,'P',10000,'monthly'),(b_plan,b,'Q',10000,'monthly');
  insert into agency.client_subscriptions (agency_id,client_id,plan_id,status) values (a,a_c1,a_plan,'active'),(a,a_c2,a_plan,'halted');
  insert into agency.invoices (agency_id,client_id,description,amount_paise,status) values (a,a_c1,'i1',5000,'issued'),(a,a_c2,'i2',5000,'issued'),(b,b_c1,'i3',5000,'issued');
  insert into agency.billing_events (agency_id,provider_event_id,event,payload) values (a,'evt_a_'||a,'x','{}');
  insert into agency.job_runs (job,status) values ('t','success');
  insert into agency.error_events (agency_id,source,message) values (a,'t','m'),(b,'t','m');
  insert into agency.ai_agents (id,agency_id,key,name,system_prompt) values (a_agent,a,'x','X','prompt text long enough');
  insert into agency.ai_conversations (id,agency_id,agent_id,user_id) values (a_conv,a,a_agent,a_owner);
  insert into agency.ai_messages (agency_id,conversation_id,role,content,tokens_in,tokens_out) values (a,a_conv,'assistant','hi',10,5);

  -- guards: subscription with another agency's plan is refused
  begin insert into agency.client_subscriptions (agency_id,client_id,plan_id) values (a,a_c1,b_plan); raise exception 'FAIL cross-agency plan';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub',a_member,'role','authenticated')::text, true);
  select count(*) into n from agency.messages; assert n = 1, 'member A sees only A messages';
  select count(*) into n from agency.invoices; assert n = 2, 'member A sees A invoices';
  select count(*) into n from agency.job_runs; assert n = 0, 'member cannot read job runs';
  select count(*) into n from agency.error_events; assert n = 0, 'member cannot read errors';
  select count(*) into n from agency.billing_events; assert n = 0, 'member cannot read billing events';
  select count(*) into n from agency.ai_usage(30); assert n = 0, 'AI usage is owner-only';
  begin insert into agency.billing_plans (agency_id,name,amount_paise,period) values (a,'M',10000,'monthly'); raise exception 'FAIL member created plan';
  exception when insufficient_privilege then null; when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  perform set_config('request.jwt.claims', json_build_object('sub',a_owner,'role','authenticated')::text, true);
  select count(*) into n from agency.error_events; assert n = 1, 'owner A sees own + system errors only, saw '||n;
  select count(*) into n from agency.billing_events; assert n = 1, 'owner sees own billing events';
  select coalesce(sum(tokens_in),0) into n from agency.ai_usage(30); assert n = 10, 'owner sees AI usage';

  perform set_config('request.jwt.claims', json_build_object('sub',b_owner,'role','authenticated')::text, true);
  select count(*) into n from agency.ad_insights; assert n = 1, 'B sees only B ad insights';
  select count(*) into n from agency.ai_usage(30); assert n = 0, 'B sees no A AI usage';

  perform set_config('request.jwt.claims', json_build_object('sub',a_cl,'role','authenticated')::text, true);
  select count(*) into n from agency.messages; assert n = 0, 'client cannot read message logs';
  select count(*) into n from agency.ad_insights; assert n = 1, 'client sees own ad insights only';
  select count(*) into n from agency.invoices; assert n = 1, 'client sees own invoices only';
  select count(*) into n from agency.client_subscriptions; assert n = 1, 'client sees own subscription only';
  update agency.invoices set status = 'paid'; get diagnostics n = row_count; assert n = 0, 'client cannot mark invoices paid';

  raise exception 'RLS_TEST_PASSED (rolled back)';
end $$;
