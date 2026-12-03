# Performance audit (Phase 6)

**Date:** 30 Nov 2026 · Measured on **live staging**, Hostinger, Node 22, Supabase Mumbai.

**Where the measurements come from:**
- Requests were made from this cloud sandbox through its egress proxy. Absolute times include that network path (the sandbox isn't in India), so treat them as upper bounds.
- **No optimisation was made:** no bottleneck was measured.

## Page load (live, desktop, signed in as an isolated test owner)

TTFB is time to first byte, DCL is DOM content loaded, Load is the full page load.

| Page | TTFB (ms) | DCL (ms) | Load (ms) | JS (KB, compressed) |
|---|---|---|---|---|
| /login | 443 | 1001 | 1294 | 133 |
| /login/admin | 291 | 393 | 461 | 136 |
| /dashboard | 655 | 761 | 783 | 142 |
| /clients | 619 | 727 | 821 | 145 |
| /leads | 411 | 547 | 920 | 145 |
| /tasks | 457 | 592 | 1445 | 145 |
| /ai | 631 | 756 | 1119 | 144 |
| /voice | 404 | 502 | 611 | 146 |
| /marketing | 415 | 527 | 1103 | 146 |
| /content | 428 | 550 | 903 | 143 |
| /automations | 393 | 465 | 813 | 140 |
| /reports | 427 | 541 | 924 | 140 |
| /integrations | 632 | 752 | 1125 | 143 |
| /billing | 385 | 482 | 797 | 143 |
| /settings | 374 | 493 | 866 | 143 |

- **JavaScript errors:** 0 console errors and 0 page errors across 13 pages × 3 viewports.
- **Responsive:** 0 horizontal overflow at 390, 820 and 1440 px.

## API and database

| Metric | Result |
|---|---|
| `GET /api/health` round trip (10 calls, from sandbox) | median 409 ms, min 381, max 1445 |
| DB latency reported by health (app → Supabase pooler) | 6–108 ms |
| Slowest app queries (`pg_stat_statements`, role `growthos_app`) | session insert mean 10.3 ms (max 404 at first connection); login lookup mean 4.0 ms; all others < 6 ms mean |
| Supabase performance advisor | INFO: 44 unindexed foreign keys, 1 unused index. WARN: 7 RLS policies call `auth.uid()` per row (should use `(select auth.uid())`); 4 tables with 2 permissive SELECT policies |

**Assessment:**
- At the current data size (one workspace, almost no rows), none of the advisor items cause measurable latency.
- **Before onboarding many clients**, apply the `(select auth.uid())` rewrite and add indexes on the most-joined foreign keys (`leads.stage_id`, `leads.owner_id`, `tasks.assignee_id`, `tasks.lead_id`, `messages.client_id`, `calls.lead_id`).
- Re-measure after real data exists. Not done now, per the measure-first rule.

## Cold start (Hostinger `lsnode`)

- **Idle exit:** the app process exits after **300 s without requests** (logged: `lsnode: no request in 300 seconds, exit`).
- **Measured on 30 Nov:**
  - The app exited at 11:08:42 and restarted on request at 11:12:31.
  - The **first request took 1.75 s**; the next ones took 0.84 s and 0.40 s.
- **Cost:** about 1 s, on the first request after a quiet period only.
- **Scheduler:** the 15-minute cron wakes the app regularly.
- **Optional mitigation:** a free uptime monitor hitting `/api/health` every 4 minutes would avoid most cold starts. Not done; it's your decision.

## Build and assets

| Metric | Result |
|---|---|
| Production build (`build:webpack`) | 48 s locally; about 44–55 s on Hostinger (build logs) |
| Client static total (all routes) | 2.1 MB uncompressed |
| Largest client chunks | 236 KB (shared app chunk), 213 KB (React framework), 198 KB (vendor), all uncompressed |
| Per-page JS transferred | about 133–146 KB compressed |

**Memory/CPU:** the Hostinger API exposes no per-app memory or CPU metrics for web hosting. **Not measured.**
