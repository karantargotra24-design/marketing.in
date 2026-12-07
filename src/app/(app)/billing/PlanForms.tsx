"use client";
import { useState } from "react";
import { ActionForm, Modal, SubmitButton } from "@/ui/forms";
import { Field } from "@/ui/kit";
import { LIMITS, LIMIT_KEYS, MODULES, MODULE_KEYS, type LimitKey, type ModuleKey } from "@/lib/entitlements";
import { assignPlanAction, saveOverrideAction, savePlanAction, syncPlansToRazorpayAction } from "./planActions";

export type PlanFormData = { id: string; name: string; tier: string; description: string | null; amount_paise: number; period: string; trial_days: number; grace_days: number;
  expired_policy: string; features: Record<string, unknown>; limits: Record<string, unknown>; razorpay_plan_id: string | null };

const GROUPS = [...new Set(MODULE_KEYS.map((k) => MODULES[k].group))];

/** Create or edit a plan: price, billing cycle, trial, grace, what happens on expiry, modules and limits. */
export function PlanEditor({ plan }: { plan?: PlanFormData }) {
  const locked = Boolean(plan?.razorpay_plan_id);
  return (
    <Modal trigger={plan ? "Edit" : "New plan"} triggerSize="sm" triggerVariant={plan ? "ghost" : "primary"} wide title={plan ? `Edit ${plan.name}` : "New plan"}
      description="Changes apply immediately to every client on this plan.">
      {() => (
        <ActionForm action={savePlanAction} className="grid gap-4">
          {plan && <input type="hidden" name="id" value={plan.id} />}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Plan name" className="sm:col-span-2"><input name="name" required maxLength={120} defaultValue={plan?.name} className="input" placeholder="Growth" /></Field>
            <Field label="Type"><select name="tier" defaultValue={plan?.tier ?? "custom"} className="input">
              {["trial", "starter", "growth", "professional", "enterprise", "custom"].map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}</select></Field>
          </div>
          <Field label="Short description (shown to the client)"><input name="description" maxLength={500} defaultValue={plan?.description ?? ""} className="input" /></Field>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Price (₹, incl. GST)" hint={locked ? "Fixed: this plan is in Razorpay" : "0 = free"}>
              <input name="amount" type="number" min={0} step="1" required defaultValue={plan ? plan.amount_paise / 100 : ""} readOnly={locked} className="input" /></Field>
            <Field label="Billing cycle"><select name="period" defaultValue={plan?.period ?? "monthly"} className="input" disabled={locked}>
              <option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Annual</option></select>
              {locked && <input type="hidden" name="period" value={plan!.period} />}</Field>
            <Field label="Trial days"><input name="trialDays" type="number" min={0} max={365} defaultValue={plan?.trial_days ?? 0} className="input" /></Field>
            <Field label="Grace days" hint="After a missed renewal"><input name="graceDays" type="number" min={0} max={90} defaultValue={plan?.grace_days ?? 7} className="input" /></Field>
          </div>
          <Field label="When the subscription ends"><select name="expiredPolicy" defaultValue={plan?.expired_policy ?? "read_only"} className="input">
            <option value="read_only">Read-only: client can still view reports and leads; actions, messaging and AI stop</option>
            <option value="locked">Locked: everything stops until renewed (data is kept)</option></select></Field>
          <fieldset><legend className="mb-2 text-[12.5px] font-medium">Modules included</legend>
            <div className="grid gap-3 sm:grid-cols-2">{GROUPS.map((g) => (
              <div key={g}><div className="mb-1 text-[11.5px] text-muted">{g}</div>
                {MODULE_KEYS.filter((k) => MODULES[k].group === g).map((k) => (
                  <label key={k} className="flex items-start gap-2 py-0.5 text-[13px]"><input type="checkbox" name={`f_${k}`} defaultChecked={plan ? plan.features[k] === true : true} className="mt-0.5" />
                    <span>{MODULES[k].label}<span className="block text-[11.5px] text-muted">{MODULES[k].detail}</span></span></label>))}
              </div>))}</div>
          </fieldset>
          <fieldset><legend className="mb-2 text-[12.5px] font-medium">Limits <span className="font-normal text-muted">(blank = unlimited)</span></legend>
            <div className="grid gap-3 sm:grid-cols-4">{LIMIT_KEYS.map((k) => (
              <Field key={k} label={LIMITS[k].label} hint={LIMITS[k].enforced === "soft" ? "Shown, never blocks leads" : undefined}>
                <input name={`l_${k}`} type="number" min={0} defaultValue={typeof plan?.limits[k] === "number" ? (plan.limits[k] as number) : ""} className="input" /></Field>))}</div>
          </fieldset>
          <div className="flex justify-end"><SubmitButton>{plan ? "Save plan" : "Create plan"}</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}

/** Start a free trial or activate a plan without Razorpay (offline payment, complimentary, custom deal). */
export function AssignPlanForm({ clientId, plans }: { clientId: string; plans: { id: string; name: string; trial_days: number; price: string }[] }) {
  const [mode, setMode] = useState<"trial" | "active">("active");
  if (!plans.length) return <p className="text-[13px] text-muted">Create a plan in Billing first.</p>;
  return (
    <ActionForm action={assignPlanAction} className="grid gap-3">
      <input type="hidden" name="clientId" value={clientId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Plan"><select name="planId" className="input">{plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.price}</option>)}</select></Field>
        <Field label="Start as"><select name="mode" value={mode} onChange={(e) => setMode(e.target.value as "trial" | "active")} className="input">
          <option value="active">Active (paid offline / complimentary)</option><option value="trial">Free trial</option></select></Field>
      </div>
      {mode === "trial"
        ? <Field label="Trial length (days)"><input name="trialDays" type="number" min={1} max={365} defaultValue={14} className="input max-w-[160px]" /></Field>
        : <Field label="Paid until (optional)" hint="Blank = runs until you change or cancel it"><input name="endDate" type="date" className="input max-w-[200px]" /></Field>}
      <div className="flex justify-end"><SubmitButton>Assign plan</SubmitButton></div>
    </ActionForm>
  );
}

/** Per-client override on top of the plan: force modules on/off, change limits, optional end date. */
export function OverrideForm({ clientId, planFeatures, planLimits, current }: {
  clientId: string; planFeatures: Record<ModuleKey, boolean>; planLimits: Record<LimitKey, number | null>;
  current: { features: Record<string, unknown>; limits: Record<string, unknown>; expires_on: string; note: string } | null;
}) {
  const v = (k: ModuleKey) => (current?.features[k] === true ? "on" : current?.features[k] === false ? "off" : "plan");
  return (
    <ActionForm action={saveOverrideAction} className="grid gap-3">
      <input type="hidden" name="clientId" value={clientId} />
      <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Module</th><th>Plan gives</th><th>This client</th></tr></thead>
        <tbody>{MODULE_KEYS.map((k) => (
          <tr key={k}><td>{MODULES[k].label}</td><td className="text-[12.5px] text-muted">{planFeatures[k] ? "Included" : "Not included"}</td>
            <td><select name={`o_${k}`} defaultValue={v(k)} aria-label={`${MODULES[k].label} override`} className="input h-8 py-0 text-[12.5px]">
              <option value="plan">Follow plan</option><option value="on">Always on</option><option value="off">Always off</option></select></td></tr>))}</tbody></table></div>
      <div className="grid gap-3 sm:grid-cols-4">{LIMIT_KEYS.map((k) => (
        <Field key={k} label={LIMITS[k].label} hint={`Plan: ${planLimits[k] ?? "unlimited"}`}>
          <input name={`l_${k}`} defaultValue={current?.limits[k] === null ? "unlimited" : typeof current?.limits[k] === "number" ? String(current.limits[k]) : ""} placeholder="Plan" className="input" /></Field>))}</div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Override ends (optional)"><input name="expiresOn" type="date" defaultValue={current?.expires_on ?? ""} className="input" /></Field>
        <Field label="Reason (audit log)" className="sm:col-span-2"><input name="note" maxLength={500} defaultValue={current?.note ?? ""} className="input" placeholder="e.g. Free AI pilot for December" /></Field>
      </div>
      <p className="text-[12px] text-muted">Limits: blank = plan&apos;s limit, a number, or &quot;unlimited&quot;. Set everything back to &quot;Follow plan&quot; and blank to remove the override.</p>
      <div className="flex justify-end"><SubmitButton>Save override</SubmitButton></div>
    </ActionForm>
  );
}

/** Creates the paid plans that exist only in Growth OS in Razorpay, so they can be sold as subscriptions. */
export function SyncPlansButton({ count, mode }: { count: number; mode: string }) {
  return <ActionForm action={syncPlansToRazorpayAction}>
    <SubmitButton size="sm" variant="secondary" pendingText="Syncing…" disabled={count === 0}>{count ? `Sync ${count} plan${count === 1 ? "" : "s"} to Razorpay (${mode})` : `All paid plans are in Razorpay (${mode})`}</SubmitButton>
    {count > 0 && <p className="mt-1 text-[11.5px] text-muted">Needed before a client can subscribe. Prices are fixed once synced.</p>}
  </ActionForm>;
}
