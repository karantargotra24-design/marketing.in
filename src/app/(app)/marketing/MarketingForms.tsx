"use client";
import { Plus, Upload } from "lucide-react";
import { ActionForm, Modal, SubmitButton } from "@/ui/forms";
import { Field } from "@/ui/kit";
import { addMetricAction, createCampaignAction, importMetricsAction } from "./actions";

type Opt = { id: string; name: string };
const today = () => new Date().toISOString().slice(0, 10);

export function NewCampaignModal({ clients, defaultClient }: { clients: Opt[]; defaultClient?: string }) {
  return (
    <Modal trigger={<><Plus className="size-4" />New campaign</>} title="Track a campaign" description="Use the exact campaign name from Ads Manager so CSV imports match it.">
      {() => (
        <ActionForm action={createCampaignAction} resetOnSuccess className="grid gap-4 sm:grid-cols-2">
          <Field label="Client"><select name="clientId" defaultValue={defaultClient ?? clients[0]?.id} className="input">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Platform"><select name="platform" className="input"><option value="meta">Meta (Facebook/Instagram)</option><option value="google">Google Ads</option><option value="other">Other</option></select></Field>
          <Field label="Campaign name" className="sm:col-span-2"><input name="name" required maxLength={200} className="input" /></Field>
          <Field label="Objective"><select name="objective" className="input"><option value="leads">Leads</option><option value="messages">Messages (WhatsApp)</option><option value="calls">Calls</option><option value="sales">Sales</option><option value="traffic">Traffic</option><option value="awareness">Awareness</option><option value="engagement">Engagement</option></select></Field>
          <Field label="Daily budget (₹)"><input name="daily_budget" type="number" min={0} className="input" /></Field>
          <div className="flex justify-end sm:col-span-2"><SubmitButton>Add campaign</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}

export function ImportMetricsModal({ clients, defaultClient }: { clients: Opt[]; defaultClient?: string }) {
  return (
    <Modal trigger={<><Upload className="size-4" />Import report CSV</>} triggerVariant="secondary" title="Import ads report" description="Meta Ads Manager: Reports → Export → CSV, with breakdown By time → Day. Google Ads: Campaigns report with the Day segment.">
      {() => (
        <ActionForm action={importMetricsAction} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Client"><select name="clientId" defaultValue={defaultClient ?? clients[0]?.id} className="input">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Platform"><select name="platform" className="input"><option value="meta">Meta</option><option value="google">Google Ads</option><option value="other">Other</option></select></Field>
          </div>
          <Field label="CSV file" hint="Needs Campaign name plus any of: Day/Reporting starts, Amount spent/Cost, Impressions, Link clicks/Clicks, Results/Leads, Conversions, Conversion value."><input type="file" name="file" accept=".csv,text/csv" required className="text-[13px]" /></Field>
          <Field label="Date for these numbers (only if the file has no Day column)"><input type="date" name="date" className="input" /></Field>
          <div className="flex justify-end"><SubmitButton pendingText="Importing…">Import</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}

export function AddMetricModal({ campaign }: { campaign: Opt }) {
  return (
    <Modal trigger="Add day" triggerVariant="ghost" triggerSize="sm" title={`Add numbers · ${campaign.name}`} description="Manual entry for one day. Re-entering a day replaces it.">
      {() => (
        <ActionForm action={addMetricAction} resetOnSuccess className="grid grid-cols-2 gap-3">
          <input type="hidden" name="campaignId" value={campaign.id} />
          <Field label="Date"><input type="date" name="date" defaultValue={today()} required className="input" /></Field>
          <Field label="Spend (₹)"><input type="number" name="spend" min={0} step="0.01" required className="input" /></Field>
          <Field label="Impressions"><input type="number" name="impressions" min={0} defaultValue={0} className="input" /></Field>
          <Field label="Clicks"><input type="number" name="clicks" min={0} defaultValue={0} className="input" /></Field>
          <Field label="Leads"><input type="number" name="leads" min={0} defaultValue={0} className="input" /></Field>
          <Field label="Revenue (₹)"><input type="number" name="revenue" min={0} defaultValue={0} className="input" /></Field>
          <div className="col-span-2 flex justify-end"><SubmitButton size="sm">Save day</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}
