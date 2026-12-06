import { NextResponse } from "next/server";
import { missingDemoCustomer, missingForAgentBureau, optionalMissing, publicConfig } from "@/lib/env";
import { accountBalanceHbar, getTopicInfo, getTokenInfo } from "@/lib/hedera";
import { getTachi, tachiSats } from "@/lib/tachi";
import { loadDeployments } from "@/lib/contracts";
import { getStoreStatus } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const cfg = publicConfig();
  const missing = missingForAgentBureau();
  const optional = optionalMissing();
  const [balance, topic, receiptToken, tachi, storage] = await Promise.all([
    accountBalanceHbar().then((value) => ({ value })).catch((err) => ({ error: errorText(err) })),
    cfg.hedera.topicId
      ? getTopicInfo(cfg.hedera.topicId).then((value) => ({ value })).catch((err) => ({ error: errorText(err) }))
      : Promise.resolve({}),
    cfg.hedera.receiptTokenId
      ? getTokenInfo(cfg.hedera.receiptTokenId).then((value) => ({ value })).catch((err) => ({ error: errorText(err) }))
      : Promise.resolve({}),
    (async () => {
      try {
        return { address: getTachi().address, sats: await tachiSats() };
      } catch (err) {
        return { error: errorText(err) };
      }
    })(),
    getStoreStatus(),
  ]);
  const hedera: Record<string, unknown> = {};
  if ("value" in balance) hedera.balanceHbar = balance.value;
  if ("error" in balance) hedera.error = balance.error;
  if ("value" in topic) hedera.topic = topic.value;
  if ("error" in topic) hedera.topicError = topic.error;
  if ("value" in receiptToken) hedera.receiptToken = receiptToken.value;
  if ("error" in receiptToken) hedera.receiptTokenError = receiptToken.error;
  const tachiData: Record<string, unknown> = { ...tachi };
  try {
    tachiData.deployments = loadDeployments();
  } catch {
    // deploy script has not run yet
  }

  return NextResponse.json({
    ok: missing.length === 0 && storage.ready,
    missing,
    demoCustomerMissing: missingDemoCustomer(),
    optionalMissing: optional,
    config: cfg,
    hedera,
    tachi: tachiData,
    storage,
  });
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
