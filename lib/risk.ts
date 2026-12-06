import crypto from "node:crypto";
import { collectEvidence } from "./report";
import { agentKey } from "./hedera";

export interface RiskDecision {
  target: string;
  score: number;
  confidence: "low" | "medium" | "high";
  decision: "allow" | "deny";
  reason: string;
  recommendedPerTx: string;
  recommendedDaily: string;
  attestationHash: string;
  signature: string;
  publicKey: string;
  payload: Record<string, unknown>;
  evidence: unknown;
}

/**
 * The request amount is in base units of the asset being spent (6 decimals for
 * the demo tUSDC). The recommended limits scale with the evidence score:
 * one token per score point per transaction, five per day.
 */
export async function checkRisk(target: string, requested?: bigint): Promise<RiskDecision> {
  const evidence = /^0\.0\.\d+$/.test(target)
    ? await collectEvidence(target)
    : /^0x[0-9a-fA-F]{40}$/.test(target)
      ? {
          score: 50,
          scoreModel: {
            version: "agentbureau-hedera-v3" as const,
            meaning: "higher_is_healthier" as const,
            coverage: 0,
            confidence: "low" as const,
            factors: [{ name: "Hedera evidence", weight: 100, rationale: "This is a Tachi EVM address; Hedera account and token evidence does not apply" }],
          },
          items: [{ label: "Target", value: target }],
          raw: {},
        }
      : (() => { throw new Error("Risk target must be a Hedera account/token ID or EVM address"); })();
  const score = evidence.score;
  const requestAmount = requested ?? 0n;
  const perTx = BigInt(Math.round(score)) * 1_000_000n;
  const daily = perTx * 5n;
  const confidence = evidence.scoreModel.confidence;
  const allow = score >= 50 && confidence !== "low" && (requestAmount === 0n || requestAmount <= perTx);
  const reason = allow
    ? `indicator ${score}/100, ${confidence} evidence confidence, and request within the derived limit`
    : confidence === "low"
      ? `evidence confidence is low (${evidence.scoreModel.coverage}% coverage); manual review is required`
      : score < 50
        ? `indicator ${score}/100 is below the 50 allow threshold`
        : "request exceeds the score-derived per-transaction limit";
  const payload = {
    target,
    score,
    confidence,
    decision: allow ? ("allow" as const) : ("deny" as const),
    requested: requestAmount.toString(),
    evidenceHash: crypto.createHash("sha256").update(JSON.stringify(evidence)).digest("hex"),
    ts: new Date().toISOString(),
  };
  const canonical = JSON.stringify(payload, Object.keys(payload).sort());
  const key = agentKey();
  const signature = Buffer.from(key.sign(Buffer.from(canonical, "utf8"))).toString("hex");
  return {
    target,
    score,
    confidence,
    decision: payload.decision,
    reason,
    recommendedPerTx: perTx.toString(),
    recommendedDaily: daily.toString(),
    attestationHash: crypto.createHash("sha256").update(canonical).digest("hex"),
    signature,
    publicKey: key.publicKey.toString(),
    payload,
    evidence,
  };
}
