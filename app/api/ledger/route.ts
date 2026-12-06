import { NextResponse } from "next/server";
import { getStore, summarize } from "@/lib/store";
import { getHcsMessages } from "@/lib/hedera";
import { has } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  const store = await getStore();
  let hcs: { messages: unknown[]; error?: string } = { messages: [] };
  if (has("HCS_TOPIC_ID")) {
    try {
      hcs = { messages: await getHcsMessages(process.env.HCS_TOPIC_ID!, 100) };
    } catch (err) {
      hcs = { messages: [], error: err instanceof Error ? err.message : String(err) };
    }
  }

  const hbar = summarize(store.ledger);
  const usdcEvents = store.ledger.filter((e) => e.asset === "TACHI_USDC");
  const usdcRevenue = usdcEvents
    .filter((e) => e.type === "revenue")
    .reduce((sum, e) => sum + Number(e.amount), 0);
  const usdcCost = usdcEvents.filter((e) => e.type === "cost").reduce((sum, e) => sum + Number(e.amount), 0);
  const tachiSatsCost = store.ledger.filter((e) => e.asset === "TACHI_SATS" && e.type === "cost").reduce((sum, e) => sum + Number(e.amount), 0);

  const byIdea = Object.fromEntries(
    ["agentbureau"].map((idea) => {
      const events = store.ledger.filter((e) => e.idea === idea);
      const tachi = events.filter((e) => e.asset === "TACHI_USDC");
      const tachiRevenue = tachi.filter((e) => e.type === "revenue").reduce((sum, e) => sum + Number(e.amount), 0);
      const tachiCost = tachi.filter((e) => e.type === "cost").reduce((sum, e) => sum + Number(e.amount), 0);
      return [
        idea,
        {
          ...summarize(events),
          tachiUsdc: {
            revenue: Number(tachiRevenue.toFixed(6)),
            cost: Number(tachiCost.toFixed(6)),
            grossProfit: Number((tachiRevenue - tachiCost).toFixed(6)),
          },
          tachiSatsCost: Math.round(events.filter((e) => e.asset === "TACHI_SATS" && e.type === "cost").reduce((sum, e) => sum + Number(e.amount), 0)),
        },
      ];
    }),
  );

  return NextResponse.json({
    summary: {
      hbar,
      tachiUsdc: {
        revenue: Number(usdcRevenue.toFixed(6)),
        cost: Number(usdcCost.toFixed(6)),
        grossProfit: Number((usdcRevenue - usdcCost).toFixed(6)),
      },
      tachiSats: { cost: Math.round(tachiSatsCost) },
    },
    byIdea,
    ledger: [...store.ledger].reverse(),
    jobs: Object.values(store.jobs).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 50),
    reports: Object.values(store.reports).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20),
    signals: Object.values(store.signals).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20),
    hcs,
  });
}
