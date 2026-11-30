-- Proves the Phase 3 hardening (F1–F4). Always rolls back.
do $$
declare a uuid := gen_random_uuid(); ow uuid := gen_random_uuid(); mem uuid := gen_random_uuid(); cl uuid := gen_random_uuid();
  c1 uuid := gen_random_uuid(); l1 uuid := gen_random_uuid(); pl uuid := gen_random_uuid(); n int;
begin
  insert into auth.users (id,email,aud,role) values (ow,'h_o@t.invalid','authenticated','authenticated'),(mem,'h_m@t.invalid','authenticated','authenticated'),(cl,'h_c@t.invalid','authenticated','authenticated');
  insert into agency.agencies (id,name) values (a,'H');
  insert into agency.profiles (id,agency_id,role) values (ow,a,'owner'),(mem,a,'member'),(cl,a,'client');
  insert into agency.clients (id,agency_id,name) values (c1,a,'C');
  insert into agency.client_users (user_id,client_id,agency_id) values (cl,c1,a);
  insert into agency.leads (id,agency_id,client_id,name) values (l1,a,c1,'L');
  insert into agency.activities (agency_id,client_id,lead_id,type,body) values (a,c1,l1,'note','internal: customer is price-sensitive');
  insert into agency.calls (agency_id,client_id,lead_id,direction,status,summary) values (a,c1,l1,'outbound','completed','summary');
  insert into agency.voice_agents (agency_id,client_id,name,greeting,script) values (a,c1,'V','hi','script');
  insert into agency.billing_plans (id,agency_id,name,amount_paise,period) values (pl,a,'P',10000,'monthly');
  insert into agency.messages (agency_id,client_id,channel,direction,kind,status) values (a,c1,'email','outbound','email','sent');
  set local role authenticated;

  perform set_config('request.jwt.claims', json_build_object('sub',cl,'role','authenticated')::text, true);
  select count(*) into n from agency.leads; assert n = 1, 'client still sees own leads';
  select count(*) into n from agency.activities; assert n = 0, 'F1: client must not read internal activities';
  select count(*) into n from agency.calls; assert n = 0, 'F1: client must not read calls';
  select count(*) into n from agency.voice_agents; assert n = 0, 'F1: client must not read voice scripts';

  perform set_config('request.jwt.claims', json_build_object('sub',mem,'role','authenticated')::text, true);
  select count(*) into n from agency.activities; assert n = 1, 'member reads activities';
  begin insert into agency.ai_agents (agency_id,key,name,system_prompt) values (a,'rogue','R','prompt text long enough'); raise exception 'FAIL F2 member created agent';
  exception when insufficient_privilege then null; when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  update agency.billing_plans set amount_paise = 1 where id = pl; get diagnostics n = row_count; assert n = 0, 'F3: member cannot edit plans';
  delete from agency.billing_plans where id = pl; get diagnostics n = row_count; assert n = 0, 'F3: member cannot delete plans';
  delete from agency.messages; get diagnostics n = row_count; assert n = 0, 'F4: member cannot delete message logs';

  perform set_config('request.jwt.claims', json_build_object('sub',ow,'role','authenticated')::text, true);
  insert into agency.ai_agents (agency_id,key,name,system_prompt) values (a,'ok','OK','prompt text long enough');
  update agency.billing_plans set amount_paise = 20000 where id = pl; get diagnostics n = row_count; assert n = 1, 'owner edits plans';
  raise exception 'RLS_TEST_PASSED (rolled back)';
end $$;
