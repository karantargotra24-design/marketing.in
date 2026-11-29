/**
 * Explainable lead score (0-100). Rule-based on purpose: every point has a reason the team can read.
 * Hot ≥ 70, Warm 40-69, Cold < 40.
 */
export type ScoreInput = {
  source: string; phone?: string | null; email?: string | null; budget?: number | null; interest?: string | null;
  createdAt: Date; lastContactedAt?: Date | null; stageKind?: "open" | "won" | "lost" | null; stagePosition?: number | null;
  stageCount?: number | null; engagements?: number; callOutcomes?: string[];
};
export type ScoreResult = { score: number; grade: "hot" | "warm" | "cold"; reasons: { label: string; points: number }[] };

const SOURCE_POINTS: Record<string, number> = {
  referral: 20, walk_in: 20, phone_call: 16, website: 14, google_ads: 14, whatsapp: 14,
  marketplace: 12, meta_ads: 10, instagram: 8, other: 5,
};

export function scoreLead(i: ScoreInput, now = new Date()): ScoreResult {
  const reasons: { label: string; points: number }[] = [];
  const add = (label: string, points: number) => { if (points) reasons.push({ label, points }); };

  add(`Source: ${i.source.replace("_", " ")}`, SOURCE_POINTS[i.source] ?? 5);
  if (i.phone && i.phone.replace(/\D/g, "").length >= 10) add("Valid phone number", 10);
  if (i.email) add("Email provided", 5);
  if (i.budget && i.budget > 0) add("Budget shared", 10);
  if (i.interest) add("Specific interest", 8);

  const ageH = (now.getTime() - i.createdAt.getTime()) / 36e5;
  if (ageH <= 24) add("New in last 24h", 10); else if (ageH <= 72) add("New in last 3 days", 5);

  const eng = Math.min(i.engagements ?? 0, 5);
  add(`${eng} conversation${eng === 1 ? "" : "s"} logged`, eng * 3);

  const outcomes = i.callOutcomes ?? [];
  if (outcomes.includes("booked")) add("Booked on a call", 15);
  else if (outcomes.includes("interested")) add("Interested on a call", 10);
  if (outcomes.includes("not_interested")) add("Said not interested", -20);
  if (outcomes.includes("wrong_number")) add("Wrong number", -25);

  if (i.stageKind === "open" && i.stagePosition != null && i.stageCount && i.stageCount > 2) {
    const progress = Math.round((i.stagePosition / (i.stageCount - 2)) * 15);
    add("Pipeline progress", Math.max(0, Math.min(15, progress)));
  }
  if (i.stageKind === "won") add("Converted", 30);

  const last = i.lastContactedAt ?? null;
  const idleDays = (now.getTime() - (last ?? i.createdAt).getTime()) / 864e5;
  if (i.stageKind !== "won" && i.stageKind !== "lost" && idleDays > 7) add("No contact for 7+ days", -10);

  let score = reasons.reduce((s, r) => s + r.points, 0);
  if (i.stageKind === "lost") { reasons.push({ label: "Marked lost", points: -score }); score = 0; }
  score = Math.max(0, Math.min(100, score));
  return { score, grade: score >= 70 ? "hot" : score >= 40 ? "warm" : "cold", reasons };
}

export const gradeOf = (score: number) => (score >= 70 ? "hot" : score >= 40 ? "warm" : "cold") as "hot" | "warm" | "cold";
