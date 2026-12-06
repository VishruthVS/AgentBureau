import { NextResponse } from "next/server";
import { body, fail } from "@/lib/api";
import { buildAgentCard } from "@/lib/identity";
import { agentBureauFlow } from "@/lib/flows";
import { createChallenge, priceTinybarFor, validateChallenge, verifyChallenge, type PaymentChallenge } from "@/lib/payments";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  return NextResponse.json(buildAgentCard());
}

/**
 * Minimal A2A-style endpoint for agent-to-agent discovery and task handoff.
 * A production A2A server implements the full task lifecycle; this demo
 * exposes the two things the other agents need: the card and a paid report.
 */
export async function POST(req: Request) {
  try {
    const input = await body<{ action?: string; target?: string; challenge?: PaymentChallenge; paymentTxId?: string }>(req);
    if (input.action === "card" || !input.action) {
      return NextResponse.json({ card: buildAgentCard() });
    }
    if (input.action === "report") {
      if (!input.target) return NextResponse.json({ error: "target_required" }, { status: 400 });
      const price = priceTinybarFor("agentbureau");
      if (!input.challenge || !input.paymentTxId) {
        return NextResponse.json({ error: "payment_required", challenge: createChallenge("agentbureau", price) }, { status: 402 });
      }
      const challenge = validateChallenge("agentbureau", price, input.challenge);
      const proof = await verifyChallenge(challenge, input.paymentTxId);
      return NextResponse.json(await agentBureauFlow({ target: input.target, jobId: challenge.jobId, payment: proof }));
    }
    return NextResponse.json({ error: "unknown_action", actions: ["card", "report"] }, { status: 400 });
  } catch (err) {
    return fail(err);
  }
}
