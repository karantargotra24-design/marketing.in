-- Proves the Phase 4 role model (Agency Admin, Client Admin vs Client Team Member, single owner). Always rolls back.
do $$
declare a uuid := gen_random_uuid(); ow uuid := gen_random_uuid(); adm uuid := gen_random_uuid(); mem uuid := gen_random_uuid();
  cadm uuid := gen_random_uuid(); cmem uuid := gen_random_uuid(); ow2 uuid := gen_random_uuid();
  c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); post uuid := gen_random_uuid(); n int;
begin
  insert into auth.users (id,email,aud,role) values (ow,'r_o@t.invalid','authenticated','authenticated'),(adm,'r_a@t.invalid','authenticated','authenticated'),
    (mem,'r_m@t.invalid','authenticated','authenticated'),(cadm,'r_ca@t.invalid','authenticated','authenticated'),(cmem,'r_cm@t.invalid','authenticated','authenticated'),
    (ow2,'r_o2@t.invalid','authenticated','authenticated');
  insert into agency.agencies (id,name) values (a,'R');
  insert into agency.profiles (id,agency_id,role) values (ow,a,'owner'),(adm,a,'admin'),(mem,a,'member'),(cadm,a,'client'),(cmem,a,'client');
  -- only one owner per agency
  begin insert into agency.profiles (id,agency_id,role) values (ow2,a,'owner'); raise exception 'FAIL second owner accepted';
  exception when unique_violation then null; end;
  insert into agency.clients (id,agency_id,name) values (c1,a,'C1'),(c2,a,'C2');
  insert into agency.client_users (user_id,client_id,agency_id,client_role) values (cadm,c1,a,'admin'),(cmem,c1,a,'member');
  insert into agency.invoices (agency_id,client_id,description,amount_paise,status) values (a,c1,'i',5000,'issued');
  insert into agency.content_posts (id,agency_id,client_id,platform,title,status) values (post,a,c1,'instagram','P','in_review');
  insert into agency.audit_logs (agency_id,actor_type,action,entity) values (a,'system','seed','x');
  set local role authenticated;

  -- Agency Admin: staff + agency settings + client deletion + audit log; not owner-only areas
  perform set_config('request.jwt.claims', json_build_object('sub',adm,'role','authenticated')::text, true);
  select count(*) into n from agency.clients; assert n = 2, 'admin sees clients';
  update agency.agencies set brand_name = 'Renamed' where id = a; get diagnostics n = row_count; assert n = 1, 'admin edits agency settings';
  select count(*) into n from agency.audit_logs; assert n >= 1, 'admin reads audit log';
  select count(*) into n from agency.job_runs; assert n = 0, 'admin cannot read system job runs (Super Admin only)';
  begin insert into agency.billing_plans (agency_id,name,amount_paise,period) values (a,'X',100,'monthly'); raise exception 'FAIL admin created billing plan';
  exception when insufficient_privilege then null; when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  delete from agency.clients where id = c2; get diagnostics n = row_count; assert n = 1, 'admin deletes a client';

  -- Agency Team Member: no audit log, no client deletion, no agency settings
  perform set_config('request.jwt.claims', json_build_object('sub',mem,'role','authenticated')::text, true);
  select count(*) into n from agency.audit_logs; assert n = 0, 'member cannot read audit log';
  update agency.agencies set brand_name = 'x' where id = a; get diagnostics n = row_count; assert n = 0, 'member cannot edit agency';
  delete from agency.clients where id = c1; get diagnostics n = row_count; assert n = 0, 'member cannot delete clients';

  -- Client Team Member: sees own client, no invoices, cannot approve content
  perform set_config('request.jwt.claims', json_build_object('sub',cmem,'role','authenticated')::text, true);
  select count(*) into n from agency.clients; assert n = 1, 'client member sees own client';
  select count(*) into n from agency.invoices; assert n = 0, 'client member cannot see invoices';
  begin perform agency.client_review_post(post, 'approved', ''); raise exception 'FAIL client member approved content';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- Nobody signed in may create login rows directly (only the app server login may call this)
  begin perform agency.create_login_user('rogue@t.invalid'); raise exception 'FAIL authenticated created a login row';
  exception when insufficient_privilege then null; when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- Client Admin: invoices + approvals
  perform set_config('request.jwt.claims', json_build_object('sub',cadm,'role','authenticated')::text, true);
  select count(*) into n from agency.invoices; assert n = 1, 'client admin sees invoices';
  perform agency.client_review_post(post, 'approved', 'ok');
  select count(*) into n from agency.content_posts where id = post and status = 'approved'; assert n = 1, 'client admin approves content';

  raise exception 'RLS_TEST_PASSED (rolled back)';
end $$;
