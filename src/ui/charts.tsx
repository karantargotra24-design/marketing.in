"use client";

import { useEffect, useRef, useState } from "react";

type Point = { label: string; value: number };
type Fmt = "num" | "inr";
const fmt = (v: number, f: Fmt) => (f === "inr" ? `₹${Math.round(v).toLocaleString("en-IN")}` : v.toLocaleString("en-IN"));
const short = (v: number, f: Fmt) => {
  const p = f === "inr" ? "₹" : "";
  if (v >= 1e7) return `${p}${(v / 1e7).toFixed(1)}Cr`;
  if (v >= 1e5) return `${p}${(v / 1e5).toFixed(1)}L`;
  if (v >= 1e3) return `${p}${(v / 1e3).toFixed(1)}K`;
  return `${p}${Math.round(v)}`;
};

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Axis max that splits into 4 round steps (1, 2, 2.5, 5 × 10^k; whole numbers for counts). */
function niceMax(v: number, integer: boolean) {
  const raw = Math.max(v, integer ? 4 : 1) / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  let step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  if (integer) step = Math.max(1, Math.ceil(step));
  return step * 4;
}

/**
 * Single-series trend (area for counts, columns for money). One axis, recessive grid,
 * 2px line, crosshair + tooltip on hover, data table for screen readers.
 */
export function TrendChart({ points, format = "num", kind = "area", height = 220, label }: { points: Point[]; format?: Fmt; kind?: "area" | "columns"; height?: number; label: string }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const padL = 44, padR = 8, padT = 10, padB = 26;
  const w = Math.max(width, 1), h = height;
  const max = niceMax(Math.max(...points.map((p) => p.value), 0), format === "num");
  const iw = w - padL - padR, ih = h - padT - padB;
  const n = points.length;
  const step = n > 1 ? iw / (kind === "columns" ? n : n - 1) : iw;
  const x = (i: number) => padL + (kind === "columns" ? step * i + step / 2 : n > 1 ? step * i : iw / 2);
  const y = (v: number) => padT + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 70))));
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const area = n ? `${line}L${x(n - 1)},${padT + ih}L${x(0)},${padT + ih}Z` : "";
  const bw = Math.max(2, Math.min(28, step - 4));

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = kind === "columns" ? Math.floor((px - padL) / step) : Math.round((px - padL) / (step || 1));
    setHover(i >= 0 && i < n ? i : null);
  };

  return (
    <div ref={ref} className="relative w-full select-none" style={{ height: h }}>
      {width > 0 && (
        <svg width={w} height={h} role="img" aria-label={label} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={w - padR} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} />
              <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--ink-faint)" className="num">{short(t, format)}</text>
            </g>
          ))}
          {points.map((p, i) => i % labelEvery === 0 && (
            <text key={i} x={x(i)} y={h - 8} textAnchor="middle" fontSize={11} fill="var(--ink-faint)">{p.label}</text>
          ))}
          {kind === "area" ? (
            <>
              <path d={area} fill="var(--accent)" opacity={0.08} />
              <path d={line} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            </>
          ) : points.map((p, i) => {
            const top = y(p.value), bh = padT + ih - top;
            return bh > 0 && <path key={i} d={`M${x(i) - bw / 2},${padT + ih}V${top + Math.min(4, bh)}q0,-4 4,-4h${bw - 8}q4,0 4,4V${padT + ih}Z`}
              fill="var(--accent)" opacity={hover == null || hover === i ? 1 : 0.45} />;
          })}
          {hover != null && points[hover] && (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + ih} stroke="var(--ink-faint)" strokeDasharray="3 3" />
              {kind === "area" && <circle cx={x(hover)} cy={y(points[hover].value)} r={4.5} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} />}
            </g>
          )}
        </svg>
      )}
      {hover != null && points[hover] && (
        <div className="pointer-events-none absolute top-1 z-10 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12px] shadow-lg"
          style={{ left: Math.min(Math.max(x(hover) - 60, 0), w - 130) }}>
          <div className="text-muted">{points[hover].label}</div>
          <div className="num font-semibold text-ink">{fmt(points[hover].value, format)}</div>
        </div>
      )}
      <table className="sr-only"><caption>{label}</caption><tbody>{points.map((p) => <tr key={p.label}><th>{p.label}</th><td>{fmt(p.value, format)}</td></tr>)}</tbody></table>
    </div>
  );
}

/** Ranked horizontal bars, one hue; value text stays in ink. */
export function BarList({ items, format = "num", empty = "No data yet" }: { items: { label: string; value: number; sub?: string }[]; format?: Fmt; empty?: string }) {
  const max = Math.max(...items.map((i) => i.value), 0);
  if (!items.length || max === 0) return <p className="py-6 text-center text-[13px] text-muted">{empty}</p>;
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((it) => (
        <li key={it.label} className="group" title={`${it.label}: ${fmt(it.value, format)}`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="truncate text-ink">{it.label}</span>
            <span className="num shrink-0 text-ink">{fmt(it.value, format)}{it.sub && <span className="ml-1.5 text-muted">{it.sub}</span>}</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-surface-2">
            <div className="h-1.5 rounded-full bg-accent transition-opacity group-hover:opacity-80" style={{ width: `${Math.max(2, (it.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Pipeline funnel: bar width = count, step conversion shown as text. */
export function Funnel({ stages }: { stages: { label: string; count: number; kind: string }[] }) {
  const max = Math.max(...stages.map((s) => s.count), 0);
  if (max === 0) return <p className="py-6 text-center text-[13px] text-muted">No leads in the pipeline yet</p>;
  return (
    <ol className="flex flex-col gap-2">
      {stages.map((s, i) => {
        const prev = i > 0 ? stages[i - 1].count : null;
        const conv = prev && s.kind !== "lost" ? Math.round((s.count / prev) * 100) : null;
        return (
          <li key={s.label} className="grid grid-cols-[110px_1fr_64px] items-center gap-3 text-[13px]" title={`${s.label}: ${s.count}`}>
            <span className="truncate text-muted">{s.label}</span>
            <div className="h-6 rounded-md bg-surface-2">
              <div className={`h-6 rounded-md ${s.kind === "lost" ? "bg-line-strong" : s.kind === "won" ? "bg-ink" : "bg-accent"}`} style={{ width: `${Math.max(1.5, (s.count / max) * 100)}%` }} />
            </div>
            <span className="num text-right text-ink">{s.count}{conv != null && <span className="ml-1 text-[11px] text-faint">{conv}%</span>}</span>
          </li>
        );
      })}
    </ol>
  );
}
