import { NextResponse } from "next/server";
import { body, configError, configErrorFor, fail } from "@/lib/api";
import { missingDemoCustomer, missingForAgentBureau } from "@/lib/env";
import { agentBureauFlow, agentBureauPaidFlow } from "@/lib/flows";
import { validateReportTarget } from "@/lib/report";
import { createChallenge, priceTinybarFor, validateChallenge, verifyChallenge, type PaymentChallenge } from "@/lib/payments";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface Body {
  target?: string;
  challenge?: PaymentChallenge;
  paymentTxId?: string;
  autoPay?: boolean;
}

export async function GET() {
  const price = priceTinybarFor("agentbureau");
  return NextResponse.json({
    idea: "agentbureau",
    priceTinybar: price.toString(),
    description: "Paid Hedera account and HTS token due-diligence reports from Mirror Node account, transaction, and token data.",
    payment: "hedera:testnet / hedera-exact",
  });
}

export async function POST(req: Request) {
  const missing = missingForAgentBureau();
  if (missing.length) return configErrorFor(missing);
  try {
    const input = await body<Body>(req);
    if (!input.target || !input.target.trim()) {
      return NextResponse.json({ error: "target_required" }, { status: 400 });
    }
    const target = input.target.trim();
    await validateReportTarget(target);
    const price = priceTinybarFor("agentbureau");

    if (input.autoPay) {
      if (process.env.NODE_ENV === "production") {
        return NextResponse.json({ error: "demo_payer_disabled", message: "Pay from your own Hedera account and submit the transaction ID." }, { status: 403 });
      }
      const customerMissing = missingDemoCustomer();
      if (customerMissing.length) return configErrorFor(customerMissing);
      return NextResponse.json(await agentBureauPaidFlow(target), { status: 200 });
    }

    if (!input.challenge) {
      const challenge = createChallenge("agentbureau", price);
      return NextResponse.json(
        {
          error: "payment_required",
          message: "Pay the exact HBAR amount with the exact memo, then resend the challenge and tx id.",
          challenge,
        },
        { status: 402 },
      );
    }

    const challenge = validateChallenge("agentbureau", price, input.challenge);
    // HashPack versions differ in whether signAndExecuteTransaction returns
    // the transaction ID. When absent, recover by matching the exact memo and
    // amount in Mirror Node history; never resend the payment.
    const proof = await verifyChallenge(challenge, input.paymentTxId);
    const result = await agentBureauFlow({
      target,
      jobId: challenge.jobId,
      payment: proof,
    });
    return NextResponse.json({ challenge, proof, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.includes("Mirror Node is temporarily unavailable") ? 503
      : message.includes("Enter a Hedera") || message.includes("No Hedera account or token") ? 400
      : 500;
    return fail(err, status);
  }
}
