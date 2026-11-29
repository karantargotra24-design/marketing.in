"use client";

import Link from "next/link";
import { useOptimistic, useTransition, useState } from "react";
import { cx, ScoreBadge } from "@/ui/kit";
import { moveStageJson } from "./actions";

type Card = { id: string; name: string; stage_id: string | null; score: number; interest: string | null; owner_name: string | null; value: number | null; budget: number | null };
type Stage = { id: string; label: string; kind: string };

export function Board({ stages, leads }: { stages: Stage[]; leads: Card[] }) {
  const [items, move] = useOptimistic(leads, (s, m: { id: string; stage: string }) => s.map((l) => (l.id === m.id ? { ...l, stage_id: m.stage } : l)));
  const [, start] = useTransition();
  const [over, setOver] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const drop = (stageId: string, id: string) => start(async () => {
    move({ id, stage: stageId });
    const r = await moveStageJson(id, stageId);
    setErr(r.ok ? null : r.error ?? "Could not move lead");
  });
  return (
    <>
      {err && <p role="alert" className="mb-3 rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">{err}</p>}
      <div className="flex gap-3 overflow-x-auto pb-4">
        {stages.map((s) => {
          const col = items.filter((l) => l.stage_id === s.id);
          const total = col.reduce((t, l) => t + (l.value ?? l.budget ?? 0), 0);
          return (
            <section key={s.id} aria-label={s.label}
              onDragOver={(e) => { e.preventDefault(); setOver(s.id); }} onDragLeave={() => setOver(null)}
              onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData("text/lead"); if (id) drop(s.id, id); }}
              className={cx("flex w-[272px] shrink-0 flex-col rounded-xl border bg-surface-2/60", over === s.id ? "border-ink" : "border-line")}>
              <header className="flex items-center justify-between px-3 py-2.5">
                <p className="text-[13px] font-semibold">{s.label} <span className="num ml-1 font-normal text-faint">{col.length}</span></p>
                {total > 0 && <span className="num text-[12px] text-muted">₹{Math.round(total).toLocaleString("en-IN")}</span>}
              </header>
              <ul className="flex min-h-24 flex-col gap-2 px-2 pb-2">
                {col.map((l) => (
                  <li key={l.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/lead", l.id)}
                    className="cursor-grab rounded-lg border border-line bg-surface p-3 shadow-[var(--shadow)] active:cursor-grabbing">
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/leads/${l.id}`} className="text-[13.5px] font-medium hover:underline">{l.name}</Link>
                      <ScoreBadge score={l.score} />
                    </div>
                    {l.interest && <p className="mt-1 truncate text-[12.5px] text-muted">{l.interest}</p>}
                    <p className="mt-2 text-[12px] text-faint">{l.owner_name ?? "Unassigned"}</p>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
