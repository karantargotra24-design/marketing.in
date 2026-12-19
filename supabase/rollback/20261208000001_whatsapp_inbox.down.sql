-- Rollback for 20261208000001_whatsapp_inbox.sql. Run only if the WhatsApp release must be removed.
-- It drops the WhatsApp tables (and any WhatsApp data written since) and restores the earlier automations check.
-- Existing CRM data is untouched. Run as one transaction.
begin;
delete from agency.automations where trigger = 'whatsapp.received';
alter table agency.automations drop constraint if exists automations_trigger_check;
alter table agency.automations add constraint automations_trigger_check
  check (trigger in ('lead.created','lead.stage_changed','call.logged','lead.stale','task.overdue'));
alter table agency.messages drop column if exists media_type, drop column if exists media_id;
drop table if exists agency.ai_reply_suggestions, agency.whatsapp_templates, agency.webhook_events,
  agency.message_status_events, agency.conversation_notes, agency.conversation_state, agency.whatsapp_settings;
delete from public.scapeos_migrations where name = '20261208000001_whatsapp_inbox.sql';
commit;
