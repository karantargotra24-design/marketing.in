import { verifyElevenLabs } from "@/lib/signatures";
import { log } from "@/lib/log";
import { processVoiceWebhook } from "@/services/voice";

export async function POST(req: Request) {
  const secret = process.env.ELEVENLABS_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "Webhook not configured" }, { status: 503 });
  const raw = await req.text();
  if (raw.length > 5_000_000) return Response.json({ error: "Too large" }, { status: 413 });
  if (!verifyElevenLabs(raw, req.headers.get("elevenlabs-signature"), secret)) return Response.json({ error: "Invalid signature" }, { status: 401 });
  try { return Response.json({ ok: true, ...(await processVoiceWebhook(JSON.parse(raw))) }); }
  catch (e) { await log.error("webhook.voice", e); return Response.json({ ok: false }, { status: 500 }); }
}
