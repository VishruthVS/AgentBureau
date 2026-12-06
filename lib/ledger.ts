import { has } from "./env";
import { submitHcs, transactionFeeTinybar } from "./hedera";
import { appendLedger, updateLedgerEvent, type IdeaId, type LedgerEvent, type LedgerType } from "./store";
import { tinybarToHbar } from "./env";

export interface RecordEventInput {
  idea: IdeaId;
  type: LedgerType;
  amount: string;
  asset: "HBAR" | "TACHI_USDC" | "TACHI_SATS";
  counterparty: string;
  jobId?: string;
  txId?: string;
  explorerUrl?: string;
  memo: string;
}

/**
 * Append to the local ledger and, when HCS is configured, publish the same
 * event to the public topic. Returns the local event plus an HCS warning.
 */
export async function recordEvent(input: RecordEventInput): Promise<{ event: LedgerEvent; hcsWarning?: string }> {
  const event = await appendLedger({ ...input, hcsStatus: "pending" });
  if (!has("HCS_TOPIC_ID")) {
    await updateLedgerEvent(event.id, { hcsStatus: "failed", explorerUrl: input.explorerUrl });
    return { event: { ...event, hcsStatus: "failed" }, hcsWarning: "HCS_TOPIC_ID is not set" };
  }
  try {
    const hcs = await submitHcs({
      p: "agenticmarket",
      v: 1,
      idea: input.idea,
      type: input.type,
      amount: input.amount,
      asset: input.asset,
      counterparty: input.counterparty,
      jobId: input.jobId ?? null,
      txId: input.txId ?? null,
      memo: input.memo,
      ts: event.ts,
    });
    await updateLedgerEvent(event.id, {
      hcsSequence: hcs.sequence,
      hcsStatus: "confirmed",
      explorerUrl: input.explorerUrl,
    });
    try {
      const fee = await transactionFeeTinybar(hcs.txId);
      if (fee && fee > 0n) {
        await appendLedger({ idea: input.idea, type: "cost", amount: tinybarToHbar(fee), asset: "HBAR", counterparty: "Hedera network", jobId: input.jobId, txId: hcs.txId, explorerUrl: hcs.explorerUrl, memo: "HCS publish fee", hcsStatus: "not_applicable" });
      }
    } catch {
      // Keep the business event even when Mirror Node fee lookup is temporarily unavailable.
    }
    return {
      event: { ...event, hcsSequence: hcs.sequence, hcsStatus: "confirmed" },
    };
  } catch (err) {
    await updateLedgerEvent(event.id, { hcsStatus: "failed", explorerUrl: input.explorerUrl });
    return {
      event: { ...event, hcsStatus: "failed" },
      hcsWarning: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function recordRevenue(input: Omit<RecordEventInput, "type">) {
  return recordEvent({ ...input, type: "revenue" });
}

export async function recordCost(input: Omit<RecordEventInput, "type">) {
  return recordEvent({ ...input, type: "cost" });
}

export async function recordCapital(input: Omit<RecordEventInput, "type">) {
  return recordEvent({ ...input, type: "capital" });
}

export async function recordRefund(input: Omit<RecordEventInput, "type">) {
  return recordEvent({ ...input, type: "refund" });
}

export async function recordDecision(input: Omit<RecordEventInput, "type" | "amount" | "asset"> & { amount?: string; asset?: "HBAR" | "TACHI_USDC" | "TACHI_SATS" }) {
  return recordEvent({ ...input, type: "decision", amount: input.amount ?? "0", asset: input.asset ?? "HBAR" });
}
