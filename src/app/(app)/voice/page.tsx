import Link from "next/link";
import { PhoneCall } from "lucide-react";
import { asUser } from "@/db/sql";
import { listCalls, listClients } from "@/db/crm";
import { requireStaff } from "@/services/auth";
import { formatPct, relativeTime } from "@/lib/format";
import { Badge, Card, CardHeader, EmptyState, Notice, PageHeader, Stat } from "@/ui/kit";
import { BarList } from "@/ui/charts";
import { ConfirmSubmit } from "@/ui/forms";
import { PURPOSES, VoiceAgentModal, type VoiceAgent } from "./VoiceForms";
import { deleteVoiceAgentAction } from "./actions";
import { voiceConfigured } from "@/services/voice";

export const metadata = { title: "Voice & calls" };

export default async function VoicePage() {
  const u = await requireStaff();
  const d = await asUser(u.userId, async (tx) => ({
    agents: await tx<(VoiceAgent & { client_name: string })[]>`select v.*, c.name as client_name from agency.voice_agents v join agency.clients c on c.id = v.client_id order by v.created_at desc`,
    calls: await listCalls(tx, { limit: 100 }),
    clients: await listClients(tx),
  }));
  const done = d.calls.filter((c) => c.status === "completed").length;
  const outcomes = Object.entries(d.calls.reduce<Record<string, number>>((m, c) => { if (c.outcome) m[c.outcome] = (m[c.outcome] ?? 0) + 1; return m; }, {}))
    .map(([k, v]) => ({ label: k.replace("_", " "), value: v })).sort((a, b) => b.value - a.value);
  const clientOpts = d.clients.map((c) => ({ id: c.id, name: c.name }));
  return (
    <>
      <PageHeader title="Voice agents & call log" description="Design AI calling agents per client and track every call outcome against the lead."
        actions={clientOpts.length ? <VoiceAgentModal clients={clientOpts} /> : undefined} />
      <div className="mb-4">{voiceConfigured() ? <Notice tone="info">ElevenLabs connected. AI calls start only from a lead, with recorded consent, an agent marked Ready and within calling hours ({process.env.VOICE_CALL_HOURS || "10-19"} IST).</Notice>
        : <Notice tone="warn"><strong>Live AI calling requires an external subscription:</strong> ElevenLabs Agents + a Twilio/SIP number (Indian numbers need DLT registration). Until connected, design and approve agents here and log calls from each lead. Nothing dials automatically.</Notice>}</div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Calls logged (latest 100)" value={d.calls.length} />
        <Stat label="Connect rate" value={d.calls.length ? formatPct(done / d.calls.length, 0) : "—"} sub={`${done} connected`} />
        <Stat label="Interested / booked" value={d.calls.filter((c) => c.outcome === "interested" || c.outcome === "booked").length} />
        <Stat label="Voice agents" value={d.agents.length} sub={`${d.agents.filter((a) => a.status === "ready").length} ready`} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-3 lg:col-span-2">
          {d.agents.length === 0 ? <Card><EmptyState icon={<PhoneCall className="size-5" />} title="No voice agents yet" description="Create one to define the opening line, questions, knowledge and human hand-off for a client." /></Card>
            : d.agents.map((a) => (
              <Card key={a.id}>
                <CardHeader title={a.name} description={`${a.client_name} · ${PURPOSES[a.purpose]} · ${a.languages.join(", ").toUpperCase()}`}
                  actions={<><Badge tone={a.status === "ready" ? "good" : a.status === "paused" ? "neutral" : "warn"}>{a.status}</Badge><VoiceAgentModal clients={clientOpts} agent={a} />
                    <form action={deleteVoiceAgentAction}><input type="hidden" name="id" value={a.id} /><ConfirmSubmit variant="ghost" message="Delete this voice agent?">Delete</ConfirmSubmit></form></>} />
                <div className="grid gap-4 p-5 text-[13px] sm:grid-cols-2">
                  <div><p className="mb-1 text-[12px] font-medium text-muted">Opening line</p><p className="italic">“{a.greeting}”</p>
                    {a.handoff_rule && <><p className="mb-1 mt-3 text-[12px] font-medium text-muted">Hands over when</p><p>{a.handoff_rule}</p></>}</div>
                  <div><p className="mb-1 text-[12px] font-medium text-muted">Qualification questions</p>
                    <ol className="list-decimal space-y-0.5 pl-4">{a.qualification_questions.map((q, i) => <li key={i}>{q}</li>)}</ol>{!a.qualification_questions.length && <p className="text-faint">None yet</p>}</div>
                </div>
              </Card>
            ))}
        </div>
        <Card className="self-start"><CardHeader title="Call outcomes" /><div className="px-5 py-4"><BarList items={outcomes} empty="Log calls from a lead to see outcomes" /></div></Card>
      </div>
      <Card className="mt-4 overflow-hidden">
        <CardHeader title="Call log" description="Latest 100 calls across clients" />
        {d.calls.length === 0 ? <EmptyState title="No calls logged yet" description="Open a lead and use Log call." /> : (
          <div className="overflow-x-auto"><table className="tbl">
            <thead><tr><th>Lead</th><th>Client</th><th>Direction</th><th>Status</th><th>Outcome</th><th>By</th><th className="text-right">Duration</th><th className="text-right">When</th></tr></thead>
            <tbody>{d.calls.map((c) => (
              <tr key={c.id}><td>{c.lead_id ? <Link href={`/leads/${c.lead_id}`} className="font-medium hover:underline">{c.lead_name}</Link> : "—"}</td><td className="text-muted">{c.client_name}</td>
                <td>{c.direction}</td><td>{c.status.replace("_", " ")}</td><td>{c.outcome ? <Badge tone={c.outcome === "booked" || c.outcome === "interested" ? "good" : "neutral"}>{c.outcome.replace("_", " ")}</Badge> : "—"}</td>
                <td className="text-muted">{c.handled_by === "ai" ? c.voice_agent_name ?? "AI" : c.user_name ?? "Team"}</td><td className="num text-right">{c.duration_sec ? `${Math.round(c.duration_sec / 60)} min` : "—"}</td><td className="text-right text-[12px] text-muted">{relativeTime(c.created_at)}</td></tr>))}
            </tbody></table></div>
        )}
      </Card>
    </>
  );
}
