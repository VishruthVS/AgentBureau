import { NextResponse } from "next/server";
import { body, configErrorFor, fail } from "@/lib/api";
import { missingDemoCustomer } from "@/lib/env";
import { payWithDemoCustomer, priceTinybarFor, verifyChallenge, createChallenge } from "@/lib/payments";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "demo_payer_disabled", message: "Pay from your own Hedera account and submit the transaction ID." }, { status: 403 });
  }
  const missing = missingDemoCustomer();
  if (missing.length) return configErrorFor(missing);
  try {
    const input = await body<{ idea: string; amountTinybar?: string; jobId: string }>(req);
    if (!input.jobId || !/^[a-zA-Z0-9_-]{1,64}$/.test(input.jobId)) {
      return NextResponse.json({ error: "invalid_job_id" }, { status: 400 });
    }

    // The price comes from the server, not from the browser. If the client sent
    // an amount, it must match exactly.
    let amount: bigint;
    try {
      amount = priceTinybarFor(input.idea);
    } catch {
      return NextResponse.json({ error: "unknown_idea" }, { status: 400 });
    }
    if (input.amountTinybar) {
      let supplied: bigint;
      try {
        supplied = BigInt(input.amountTinybar);
      } catch {
        return NextResponse.json({ error: "invalid_amount" }, { status: 400 });
      }
      if (supplied !== amount) return NextResponse.json({ error: "amount_mismatch" }, { status: 400 });
    }

    const challenge = createChallenge(input.idea, amount, input.jobId);
    const payment = await payWithDemoCustomer(challenge.memo, amount);
    try {
      const proof = await verifyChallenge(challenge, payment.txId);
      return NextResponse.json({ challenge, payment, proof });
    } catch (err) {
      // Preserve the submitted transaction ID so the UI can retry verification
      // without sending a second payment.
      return NextResponse.json(
        {
          error: "payment_submitted_verification_pending",
          message: err instanceof Error ? err.message : String(err),
          challenge,
          payment,
          verificationPending: true,
        },
        { status: 502 },
      );
    }
  } catch (err) {
    return fail(err);
  }
}
