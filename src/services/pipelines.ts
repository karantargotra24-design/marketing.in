export type StageTemplate = { key: string; label: string; kind: "open" | "won" | "lost" };
export type PipelineTemplate = "general" | "automotive" | "real_estate" | "services";

/** Default pipelines. Automotive follows a dealership lead flow (enquiry → test drive → booking). */
export const PIPELINES: Record<PipelineTemplate, { label: string; stages: StageTemplate[] }> = {
  general: { label: "General sales", stages: [
    { key: "new", label: "New", kind: "open" }, { key: "contacted", label: "Contacted", kind: "open" },
    { key: "qualified", label: "Qualified", kind: "open" }, { key: "proposal", label: "Proposal", kind: "open" },
    { key: "won", label: "Won", kind: "won" }, { key: "lost", label: "Lost", kind: "lost" } ] },
  automotive: { label: "Car dealership", stages: [
    { key: "new", label: "New enquiry", kind: "open" }, { key: "contacted", label: "Contacted", kind: "open" },
    { key: "test_drive", label: "Test drive", kind: "open" }, { key: "negotiation", label: "Negotiation", kind: "open" },
    { key: "booked", label: "Booked", kind: "won" }, { key: "lost", label: "Lost", kind: "lost" } ] },
  real_estate: { label: "Real estate", stages: [
    { key: "new", label: "New enquiry", kind: "open" }, { key: "contacted", label: "Contacted", kind: "open" },
    { key: "site_visit", label: "Site visit", kind: "open" }, { key: "negotiation", label: "Negotiation", kind: "open" },
    { key: "booked", label: "Booked", kind: "won" }, { key: "lost", label: "Lost", kind: "lost" } ] },
  services: { label: "Services / clinic", stages: [
    { key: "new", label: "New", kind: "open" }, { key: "contacted", label: "Contacted", kind: "open" },
    { key: "appointment", label: "Appointment", kind: "open" }, { key: "won", label: "Converted", kind: "won" },
    { key: "lost", label: "Lost", kind: "lost" } ] },
};

export function templateForIndustry(industry: string | null | undefined): PipelineTemplate {
  const i = (industry ?? "").toLowerCase();
  if (/car|auto|motor|dealer|vehicle|bike/.test(i)) return "automotive";
  if (/real|estate|property|builder|realty/.test(i)) return "real_estate";
  if (/clinic|health|salon|service|dental|doctor|coach/.test(i)) return "services";
  return "general";
}
