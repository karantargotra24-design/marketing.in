-- Growth OS isolation test. Always rolls back (ends by raising). Expected: "RLS_TEST_PASSED (rolled back)".
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  a_owner uuid := gen_random_uuid(); a_member uuid := gen_random_uuid(); a_cl uuid := gen_random_uuid(); b_owner uuid := gen_random_uuid();
  a_c1 uuid := gen_random_uuid(); a_c2 uuid := gen_random_uuid(); b_c1 uuid := gen_random_uuid();
  a_s1 uuid := gen_random_uuid(); a2_s1 uuid := gen_random_uuid(); b_s1 uuid := gen_random_uuid();
  a_l1 uuid := gen_random_uuid(); a_l2 uuid := gen_random_uuid(); b_l1 uuid := gen_random_uuid();
  a_post uuid := gen_random_uuid(); a_agent uuid := gen_random_uuid(); a_conv uuid := gen_random_uuid();
  n int; ok boolean;
begin
  insert into auth.users (id, email, aud, role) values (a_owner,'ao@t.invalid','authenticated','authenticated'),(a_member,'am@t.invalid','authenticated','authenticated'),
    (a_cl,'ac@t.invalid','authenticated','authenticated'),(b_owner,'bo@t.invalid','authenticated','authenticated');
  insert into agency.agencies (id,name) values (a,'A'),(b,'B');
  insert into agency.profiles (id,agency_id,role) values (a_owner,a,'owner'),(a_member,a,'member'),(a_cl,a,'client'),(b_owner,b,'owner');
  insert into agency.credentials (user_id,password_hash) values (a_owner,'x');
  insert into agency.clients (id,agency_id,name) values (a_c1,a,'A1'),(a_c2,a,'A2'),(b_c1,b,'B1');
  insert into agency.client_users (user_id,client_id,agency_id) values (a_cl,a_c1,a);
  insert into agency.pipeline_stages (id,agency_id,client_id,key,label,position) values (a_s1,a,a_c1,'new','New',0),(a2_s1,a,a_c2,'new','New',0),(b_s1,b,b_c1,'new','New',0);
  insert into agency.leads (id,agency_id,client_id,stage_id,name) values (a_l1,a,a_c1,a_s1,'L1'),(a_l2,a,a_c2,a2_s1,'L2'),(b_l1,b,b_c1,b_s1,'BL');
  insert into agency.content_posts (id,agency_id,client_id,platform,title,status) values (a_post,a,a_c1,'instagram','P','in_review');
  insert into agency.ai_agents (id,agency_id,key,name,system_prompt) values (a_agent,a,'x','X','prompt text long enough');
  insert into agency.ai_conversations (id,agency_id,agent_id,user_id) values (a_conv,a,a_agent,a_owner);
  insert into agency.notifications (agency_id,user_id,title) values (a,a_owner,'for owner'),(a,a_member,'for member');

  -- Trigger guards (run as table owner, before switching role): cross-tenant references are refused
  begin insert into agency.leads (agency_id,client_id,name) values (a,b_c1,'x'); raise exception 'FAIL lead into other agency client';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into agency.leads (agency_id,client_id,stage_id,name) values (a,a_c1,a2_s1,'x'); raise exception 'FAIL stage of other client';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into agency.leads (agency_id,client_id,owner_id,name) values (a,a_c1,a_cl,'x'); raise exception 'FAIL client user as owner';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  set local role authenticated;

  -- Agency A member: sees A's leads only, can write
  perform set_config('request.jwt.claims', json_build_object('sub',a_member,'role','authenticated')::text, true);
  select count(*) into n from agency.leads; assert n = 2, 'member A sees 2 leads, saw '||n;
  select count(*) into n from agency.leads where agency_id = b; assert n = 0, 'member A must not see B leads';
  update agency.leads set name = 'B hacked' where id = b_l1; get diagnostics n = row_count; assert n = 0, 'A must not update B lead';
  select count(*) into n from agency.notifications; assert n = 1, 'member sees only own notification';
  select count(*) into n from agency.ai_conversations; assert n = 0, 'conversations are private to their user';
  begin perform 1 from agency.credentials; raise exception 'FAIL credentials readable';
  exception when insufficient_privilege then null; end;
  begin perform lead_webhook_token from agency.clients; raise exception 'FAIL webhook token readable';
  exception when insufficient_privilege then null; end;
  begin insert into agency.leads (agency_id,client_id,name) values (b,b_c1,'x'); raise exception 'FAIL A inserted into B';
  exception when insufficient_privilege or check_violation then null; when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into agency.integrations (agency_id,provider) values (a,'x'); raise exception 'FAIL member wrote integrations';
  exception when insufficient_privilege then null; when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- Agency B owner: sees only B
  perform set_config('request.jwt.claims', json_build_object('sub',b_owner,'role','authenticated')::text, true);
  select count(*) into n from agency.leads; assert n = 1, 'owner B sees 1 lead';
  select count(*) into n from agency.content_posts; assert n = 0, 'B sees no A posts';
  select count(*) into n from agency.automation_runs; assert n = 0, 'B sees no A runs';

  -- Client login of A1: read-only, own client only
  perform set_config('request.jwt.claims', json_build_object('sub',a_cl,'role','authenticated')::text, true);
  select count(*) into n from agency.leads; assert n = 1, 'client sees only own client leads, saw '||n;
  select count(*) into n from agency.leads where client_id = a_c2; assert n = 0, 'client must not see sibling client';
  select count(*) into n from agency.tasks; assert n = 0, 'client sees no tasks';
  select count(*) into n from agency.ai_agents; assert n = 0, 'client sees no agents';
  update agency.leads set name = 'x' where id = a_l1; get diagnostics n = row_count; assert n = 0, 'client cannot edit leads';
  begin insert into agency.leads (agency_id,client_id,name) values (a,a_c1,'x'); raise exception 'FAIL client inserted lead';
  exception when insufficient_privilege then null; when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform agency.client_review_post(a_post, 'approved', 'looks good');
  select count(*) into n from agency.content_posts where id = a_post and status = 'approved'; assert n = 1, 'client can approve own post';

  -- Client of A cannot review B posts (and B has none in review it can reach)
  begin perform agency.client_review_post(gen_random_uuid(), 'approved', ''); raise exception 'FAIL reviewed unknown post';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  raise exception 'RLS_TEST_PASSED (rolled back)';
end $$;
