import { NextResponse } from "next/server";
import { buildAgentCard } from "@/lib/identity";
import { identityFromEnv } from "@/lib/uaid";
import { publicConfig } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  const cfg = publicConfig();
  return NextResponse.json({
    ...buildAgentCard(),
    x402: {
      scheme: "hedera-exact",
      network: "hedera:testnet",
      payTo: cfg.hedera.accountId || null,
      amountTinybar: cfg.prices.agentBureauTinybar,
    },
    identity: identityFromEnv(),
    publishedAt: new Date().toISOString(),
  });
}
