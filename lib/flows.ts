import { keccak256, toBytes } from "viem";
import {
  agentAccountId,
  agentKey,
  accountBalanceHbar,
  associateReceipt,
  mintReceipt,
  transferHbar,
  transferReceipt,
  transactionFeeTinybar,
  verifyPayment,
} from "./hedera";
import { has, tinybarToHbar } from "./env";
import { recordCapital, recordCost, recordDecision, recordRefund, recordRevenue } from "./ledger";
import { payAndVerify, priceTinybarFor } from "./payments";
import { generateReport } from "./report";
import { generateSignal, type SignalDraft } from "./signal";
import { checkRisk } from "./risk";
import {
  getTachi,
  getTachiClient,
  readContract,
  simulateContract,
  writeContract,
  writeContractWithClient,
  tachiGasFeeSats,
} from "./tachi";
import { getAddress } from "./contracts";
import { formatToken } from "./units";
import {
  claimJobForPayment,
  getReport,
  getStore,
  newId,
  saveJob,
  saveReport,
  saveSignal,
  patchJob,
  patchReport,
  type IdeaId,
  type JobRecord,
} from "./store";

const DATA_COST_TINYBAR = 50_000_000n;
const SUBCONTRACTOR_COST_TINYBAR = 200_000_000n;
const SIGNAL_DATA_COST_TINYBAR = 10_000_000n;

async function recordTachiGasCost(idea: IdeaId, tx: { txHash: string; explorerUrl: string; receipt: { gas_used: number } }, jobId?: string) {
  await recordCost({ idea, amount: tachiGasFeeSats(tx.receipt.gas_used), asset: "TACHI_SATS", counterparty: "Tachi Signet network", jobId, txId: tx.txHash, explorerUrl: tx.explorerUrl, memo: `Tachi EVM gas (${tx.receipt.gas_used} gas)` });
}

async function refundDuplicateDemoPayment(params: { jobId: string; payer: string; paymentTxId: string; amount: bigint }) {
  const idPart = params.paymentTxId.replace(/[^a-zA-Z0-9]/g, "").slice(-24);
  const refundMemo = `am:agentbureau:refund:${idPart}`;
  const refundLabel = `duplicate demo payment refund for ${params.paymentTxId}`;
  const existingRefund = (await getStore()).ledger.find((event) => event.jobId === params.jobId && event.type === "refund" && event.memo === refundLabel);
  if (existingRefund) return { txId: existingRefund.txId, explorerUrl: existingRefund.explorerUrl, alreadyRefunded: true };

  const intentMemo = `refund intent for duplicate payment ${params.paymentTxId}`;
  const intent = (await getStore()).ledger.some((event) => event.jobId === params.jobId && event.type === "decision" && event.memo === intentMemo);
  let refundTx: { txId: string; explorerUrl: string };
  if (intent) {
    const recovered = await verifyPayment({ memo: refundMemo, minTinybar: params.amount, payTo: params.payer, timeoutMs: 6000, pollMs: 1000 });
    if (recovered.payer !== agentAccountId()) throw new Error("Duplicate-payment refund could not be safely recovered; no second refund was sent.");
    refundTx = { txId: recovered.txId, explorerUrl: recovered.explorerUrl };
  } else {
    await recordDecision({ idea: "agentbureau", counterparty: params.payer, jobId: params.jobId, memo: intentMemo });
    refundTx = await transferHbar({ fromId: agentAccountId(), fromKey: agentKey(), toId: params.payer, amountTinybar: params.amount, memo: refundMemo });
  }
  const refund = await recordRefund({ idea: "agentbureau", amount: tinybarToHbar(params.amount), asset: "HBAR", counterparty: params.payer, jobId: params.jobId, txId: refundTx.txId, explorerUrl: refundTx.explorerUrl, memo: refundLabel });
  const fee = await transactionFeeTinybar(refundTx.txId).catch(() => undefined);
  if (fee && fee > 0n) await recordCost({ idea: "agentbureau", amount: tinybarToHbar(fee), asset: "HBAR", counterparty: "Hedera network", jobId: params.jobId, txId: refundTx.txId, explorerUrl: refundTx.explorerUrl, memo: "duplicate-payment refund transaction fee" });
  return { ...refundTx, ledgerEventId: refund.event.id, alreadyRefunded: false };
}

const ESCROW_STATUS = ["none", "created", "accepted", "delivered", "approved", "rejected", "refunded"] as const;

/** Decode the positional tuple returned by JobEscrow.getJob. */
function decodeEscrowJob(raw: any) {
  const row = Array.isArray(raw) ? raw : Object.values(raw ?? {});
  return {
    client: row[0] as string,
    provider: row[1] as string,
    evaluator: row[2] as string,
    token: row[3] as string,
    amount: String(row[4] ?? "0"),
    deadline: String(row[5] ?? "0"),
    specHash: row[6] as string,
    deliverableHash: row[7] as string,
    status: ESCROW_STATUS[Number(row[8])] ?? String(row[8]),
  };
}

export function id32(value: string): `0x${string}` {
  return keccak256(toBytes(value));
}

export function nowJob(idea: IdeaId): JobRecord {
  const id = newId(idea);
  const now = new Date().toISOString();
  return { id, idea, status: "created", createdAt: now, updatedAt: now };
}

/**
 * Transfer a receipt NFT to the demo customer. The customer account must be
 * associated with the collection first; association may already exist, so a
 * failure there is not fatal. If the transfer still fails, the serial stays in
 * the treasury and the caller can report the warning.
 */
async function deliverReceipt(serial: number, customerId?: string): Promise<{
  transfer?: { txId: string; explorerUrl: string };
  warning?: string;
}> {
  if (!customerId || customerId === agentAccountId()) return {};
  try {
    if (customerId === process.env.DEMO_CUSTOMER_ACCOUNT_ID && has("DEMO_CUSTOMER_PRIVATE_KEY")) {
      try {
        await associateReceipt(customerId, process.env.DEMO_CUSTOMER_PRIVATE_KEY!);
      } catch {
        // TOKEN_ALREADY_ASSOCIATED is the normal case on a second purchase.
      }
    }
    const transfer = await transferReceipt(serial, customerId);
    return { transfer };
  } catch (err) {
    return { warning: err instanceof Error ? err.message : String(err) };
  }
}

async function payConfiguredCosts(jobId: string, idea: IdeaId, opts: { data?: bigint; subcontractor?: bigint } = {}, recovering = false) {
  const results: Array<Record<string, unknown>> = [];
  const minFloat = Number(process.env.MIN_FLOAT_HBAR ?? 20);
  const balance = Number(await accountBalanceHbar());
  const pauseOptionalSpend = balance < minFloat;
  const legs = [
    {
      kind: "data",
      amount: opts.data,
      account: process.env.DATA_PROVIDER_ACCOUNT_ID,
      memo: `am:${idea}:data:${jobId}`,
      label: "data provider",
    },
    {
      kind: "subcontractor",
      amount: opts.subcontractor,
      account: process.env.SUBCONTRACTOR_ACCOUNT_ID,
      memo: `am:${idea}:sub:${jobId}`,
      label: "specialist subcontractor",
    },
  ];

  for (const leg of legs) {
    if (!leg.amount || !leg.account || !leg.account.trim()) continue;
    const recorded = (await getStore()).ledger.find((event) => event.jobId === jobId && event.type === "cost" && event.counterparty === leg.account);
    if (recorded) { results.push({ kind: leg.kind, skipped: true, reason: "already_recorded", ledger: recorded }); continue; }
    if (recovering) {
      try {
        const proof = await verifyPayment({ memo: leg.memo, minTinybar: leg.amount, payTo: leg.account, timeoutMs: 8000, pollMs: 1000 });
        if (proof.payer === agentAccountId()) {
          const event = await recordCost({ idea, amount: tinybarToHbar(leg.amount), asset: "HBAR", counterparty: leg.account, jobId, txId: proof.txId, explorerUrl: proof.explorerUrl, memo: `${leg.label} (recovered after retry)` });
          const fee = await transactionFeeTinybar(proof.txId).catch(() => undefined);
          if (fee && fee > 0n) await recordCost({ idea, amount: tinybarToHbar(fee), asset: "HBAR", counterparty: "Hedera network", jobId, txId: proof.txId, explorerUrl: proof.explorerUrl, memo: `${leg.kind} transfer fee` });
          results.push({ kind: leg.kind, skipped: true, reason: "transfer_recovered_from_mirror_node", ledger: event.event });
          continue;
        }
      } catch {
        // Do not blindly resend an ambiguous transfer during recovery. The
        // ledger records the unresolved cost for operator reconciliation.
        const decision = await recordDecision({ idea, counterparty: leg.account, jobId, memo: `${leg.kind} transfer outcome ambiguous during recovery; not resent automatically` });
        results.push({ kind: leg.kind, skipped: true, reason: "ambiguous_recovery_not_resent", ledger: decision.event });
        continue;
      }
    }
    if (pauseOptionalSpend) {
      const decision = await recordDecision({ idea, counterparty: leg.account, jobId, memo: `optional ${leg.kind} spend paused: float ${balance.toFixed(2)} HBAR is below MIN_FLOAT_HBAR ${minFloat}` });
      results.push({ kind: leg.kind, skipped: true, reason: "low_float", ledger: decision.event });
      continue;
    }
    try {
      const tx = await transferHbar({
        fromId: agentAccountId(),
        fromKey: agentKey(),
        toId: leg.account,
        amountTinybar: leg.amount,
        memo: leg.memo,
      });
      const event = await recordCost({
        idea,
        amount: tinybarToHbar(leg.amount),
        asset: "HBAR",
        counterparty: leg.account,
        jobId,
        txId: tx.txId,
        explorerUrl: tx.explorerUrl,
        memo: leg.label,
      });
      results.push({ kind: leg.kind, tx, ledger: event.event });
      const fee = await transactionFeeTinybar(tx.txId).catch(() => undefined);
      if (fee && fee > 0n) await recordCost({ idea, amount: tinybarToHbar(fee), asset: "HBAR", counterparty: "Hedera network", jobId, txId: tx.txId, explorerUrl: tx.explorerUrl, memo: `${leg.kind} transfer fee` });
    } catch (err) {
      // A misconfigured optional counterparty must not destroy a paid job.
      const message = err instanceof Error ? err.message : String(err);
      const decision = await recordDecision({
        idea,
        counterparty: leg.account,
        jobId,
        memo: `${leg.kind} cost payment failed: ${message}`,
      });
      results.push({ kind: leg.kind, error: message, ledger: decision.event });
    }
  }
  return results;
}

async function treasuryDecision(idea: IdeaId) {
  try {
    const balance = Number(await accountBalanceHbar());
    const min = Number(process.env.MIN_FLOAT_HBAR ?? 20);
    const target = Number(process.env.TARGET_FLOAT_HBAR ?? 100);
    const action = balance < min ? "optional_spend_paused" : balance > target ? "hold_premium_spend_for_manual_review" : "hold";
    const event = await recordDecision({
      idea,
      counterparty: agentAccountId(),
      memo: `balance ${balance.toFixed(2)} HBAR; policy ${action}`,
    });
    return { balanceHbar: balance, action, ledger: event.event };
  } catch (err) {
    return { balanceHbar: null, action: "unknown", error: err instanceof Error ? err.message : String(err) };
  }
}

// ---------------------------------------------------------------------------
// AgentBureau
// ---------------------------------------------------------------------------

export async function agentBureauFlow(params: {
  target: string;
  payment: { txId: string; explorerUrl: string; payer?: string };
  jobId?: string;
}) {
  const jobId = params.jobId ?? newId("agentbureau");
  const price = priceTinybarFor("agentbureau");
  const job: JobRecord = {
    ...nowJob("agentbureau"),
    id: jobId,
    status: "paid",
    target: params.target,
    customer: params.payment.payer,
    amount: price.toString(),
    asset: "HBAR",
    paymentTxId: params.payment.txId,
    paymentExplorerUrl: params.payment.explorerUrl,
  };
  const internalPayers = new Set([agentAccountId(), process.env.DEMO_CUSTOMER_ACCOUNT_ID ?? "", ...(process.env.BUILDER_ACCOUNT_IDS ?? "").split(",").map((id) => id.trim())].filter(Boolean));
  const isDemoPayer = !!params.payment.payer && params.payment.payer === process.env.DEMO_CUSTOMER_ACCOUNT_ID;
  const internalDemoPayment = isDemoPayer && process.env.NODE_ENV !== "production";
  if (params.payment.payer && internalPayers.has(params.payment.payer) && !internalDemoPayment) {
    throw new Error("Payments from the agent, demo payer, or configured builder accounts cannot be recognized as revenue.");
  }
  const claim = await claimJobForPayment(job, params.payment.txId);
  let current = claim.ok ? claim.job : claim.existing;
  if (!claim.ok && (current.paymentTxId !== params.payment.txId || current.id !== jobId || current.target !== params.target)) {
    if (internalDemoPayment && current.id === jobId && current.target === params.target && current.status === "delivered" && current.reportId && params.payment.payer) {
      const report = await getReport(current.reportId);
      if (report) {
        const duplicatePaymentRefund = await refundDuplicateDemoPayment({ jobId, payer: params.payment.payer, paymentTxId: params.payment.txId, amount: price });
        return { jobId, report, reportId: report.id, costs: [], anchor: current.tachiTxId ? { txHash: current.tachiTxId, explorerUrl: current.tachiExplorerUrl } : undefined, nft: current.receiptSerial ? { serials: [current.receiptSerial] } : undefined, transfer: current.receiptTransferTxId ? { txId: current.receiptTransferTxId } : undefined, duplicatePaymentRefund, decision: { action: "previously_delivered;duplicate_demo_payment_refunded" } };
      }
    }
    throw new Error(`Payment ${params.payment.txId} or job ${jobId} is already assigned to a different job.`);
  }
  if (current.stage === "delivered" && current.reportId) {
    const report = await getReport(current.reportId);
    if (report) return { jobId, report, reportId: report.id, costs: [], anchor: current.tachiTxId ? { txHash: current.tachiTxId, explorerUrl: current.tachiExplorerUrl } : undefined, nft: current.receiptSerial ? { serials: [current.receiptSerial] } : undefined, transfer: current.receiptTransferTxId ? { txId: current.receiptTransferTxId } : undefined, decision: { action: "already_delivered" } };
  }
  try {
    let revenueEvent = (await getStore()).ledger.find((event) => event.jobId === jobId && (event.type === "revenue" || event.type === "capital"));
    if (!revenueEvent) {
      const input = {
        idea: "agentbureau" as const, amount: tinybarToHbar(price), asset: "HBAR" as const,
        counterparty: params.payment.payer ?? "external customer", jobId,
        txId: params.payment.txId, explorerUrl: params.payment.explorerUrl,
        memo: internalDemoPayment ? `internal demo payment, not revenue: report ${params.target}` : `report sale: ${params.target}`,
      };
      const ledgerEntry = internalDemoPayment ? await recordCapital(input) : await recordRevenue(input);
      revenueEvent = ledgerEntry.event;
    }
    if (current.stage === "claimed" || !current.stage) current = await patchJob(jobId, { stage: "revenue_recorded", status: "paid", error: undefined }) ?? current;

    const priorCosts = (await getStore()).ledger.filter((event) => event.jobId === jobId && event.type === "cost");
    let costs: Array<Record<string, unknown>> = [];
    if (current.stage === "revenue_recorded" || current.stage === "claimed" || current.stage === "costs_pending") {
      const recoveringCosts = current.stage === "costs_pending";
      current = await patchJob(jobId, { stage: "costs_pending" }) ?? current;
      costs = await payConfiguredCosts(jobId, "agentbureau", { data: DATA_COST_TINYBAR, subcontractor: SUBCONTRACTOR_COST_TINYBAR }, recoveringCosts);
      current = await patchJob(jobId, { stage: "costs_recorded" }) ?? current;
    }
    const saved = current.reportId ? await getReport(current.reportId) : undefined;
    let report: any = saved;
    let reportId = current.reportId;
    if (!report) {
      report = await generateReport(params.target);
      reportId = report.contentHash.slice(2, 18);
      await saveReport({ id: reportId!, target: report.target, markdown: report.markdown, score: report.score, evidence: report.evidence as unknown as Record<string, unknown>, contentHash: report.contentHash, createdAt: new Date().toISOString(), inferenceCostHbar: report.inferenceCostHbar });
      current = await patchJob(jobId, { stage: "report_saved", reportId }) ?? current;
    }
    if (report.inferenceCostHbar && !(await getStore()).ledger.some((event) => event.jobId === jobId && event.memo === "OpenAI report inference usage")) await recordCost({ idea: "agentbureau", amount: report.inferenceCostHbar, asset: "HBAR", counterparty: "OpenAI API (usage estimate)", jobId, memo: "OpenAI report inference usage" });
    let anchor: { txHash: string; explorerUrl: string } | undefined;
    if (current.tachiTxId && current.tachiExplorerUrl) anchor = { txHash: current.tachiTxId, explorerUrl: current.tachiExplorerUrl };
    else {
      const written = await writeContract("ReceiptAnchor", "anchor", [id32(jobId), report.contentHash, params.payment.txId, "agentbureau"]);
      await recordTachiGasCost("agentbureau", written, jobId);
      anchor = written;
      current = await patchJob(jobId, { stage: "anchored", tachiTxId: anchor.txHash, tachiExplorerUrl: anchor.explorerUrl }) ?? current;
    }
    let serial = current.receiptSerial;
    let nft: any = serial ? { serials: [serial] } : undefined;
    let nftWarning: string | undefined;
    if (!serial) {
      try {
        nft = await mintReceipt(`am://r/${report.contentHash}`);
        serial = nft.serials?.[0];
        const mintFee = await transactionFeeTinybar(nft.txId).catch(() => undefined);
        if (mintFee && mintFee > 0n) await recordCost({ idea: "agentbureau", amount: tinybarToHbar(mintFee), asset: "HBAR", counterparty: "Hedera network", jobId, txId: nft.txId, explorerUrl: nft.explorerUrl, memo: "receipt NFT mint fee" });
        if (serial) current = await patchJob(jobId, { stage: "nft_minted", receiptSerial: serial }) ?? current;
      } catch (err) { nftWarning = err instanceof Error ? err.message : String(err); }
    }
    let transfer: { txId: string; explorerUrl: string } | undefined;
    if (serial && !current.receiptTransferTxId) {
      const delivery = await deliverReceipt(serial, params.payment.payer);
      transfer = delivery.transfer;
      if (delivery.transfer) current = await patchJob(jobId, { receiptTransferTxId: delivery.transfer.txId }) ?? current;
      if (delivery.warning) nftWarning = nftWarning ? `${nftWarning}; ${delivery.warning}` : delivery.warning;
    }
    await patchReport(reportId!, { tachiTxId: anchor.txHash, tachiExplorerUrl: anchor.explorerUrl, receiptSerial: serial });
    await patchJob(jobId, { status: "delivered", stage: "delivered", error: undefined, reportId, tachiTxId: anchor.txHash, tachiExplorerUrl: anchor.explorerUrl, hcsSequence: revenueEvent.hcsSequence });
    const decision = await treasuryDecision("agentbureau");
    return { jobId, report, reportId, costs: priorCosts.length ? [] : costs, anchor, nft, nftWarning, transfer, decision };
  } catch (err) {
    await patchJob(jobId, { status: "failed", error: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

export async function agentBureauPaidFlow(target: string) {
  const amount = priceTinybarFor("agentbureau");
  const paid = await payAndVerify("agentbureau", amount);
  return {
    challenge: paid.challenge,
    payment: paid.payment,
    proof: paid.proof,
    result: await agentBureauFlow({ target, jobId: paid.challenge.jobId, payment: paid.proof }),
  };
}

// ---------------------------------------------------------------------------
// AgentShield
// ---------------------------------------------------------------------------

export async function agentShieldFlow(params: { payee: string; amount: string; category?: string; execute?: boolean; acknowledgeRiskDeny?: boolean }) {
  const payee = params.payee as `0x${string}`;
  const amount = BigInt(params.amount);
  const category = id32(params.category ?? "agentbureau:data");
  const jobId = newId("shield");

  // Resolve both guards before any write. A contract allowlist pass alone must
  // never be presented as an overall risk approval or trigger execution.
  const check = await simulateContract("SpendVault", "spend", [payee, amount, category]);
  const risk = await checkRisk(payee, amount);
  const riskDenied = risk.decision === "deny";
  const executionBlockedReason = check.ok && params.execute && riskDenied && !params.acknowledgeRiskDeny
    ? "risk_denial_requires_explicit_operator_acknowledgement"
    : undefined;
  const riskOverrideUsed = Boolean(check.ok && params.execute && riskDenied && params.acknowledgeRiskDeny);

  let spend: Awaited<ReturnType<typeof writeContract>> | undefined;
  if (check.ok && params.execute && !executionBlockedReason) {
    spend = await writeContract("SpendVault", "spend", [payee, amount, category]);
    await recordTachiGasCost("agentshield", spend, jobId);
  }

  // A spend to a third party is a real cost; a transfer to the agent itself is
  // only a policy test and must not distort the P&L.
  if (spend && payee.toLowerCase() !== getTachi().address.toLowerCase()) {
    await recordCost({
      idea: "agentshield",
      amount: formatToken(amount),
      asset: "TACHI_USDC",
      counterparty: payee,
      jobId,
      txId: spend.txHash,
      explorerUrl: spend.explorerUrl,
      memo: riskOverrideUsed ? "policy-approved spend after explicit risk override" : "policy-approved spend",
    });
  }

  const verdict = !check.ok
    ? "REJECTED"
    : riskDenied
      ? spend ? "EXECUTED_WITH_RISK_OVERRIDE" : "POLICY_ALLOWED_RISK_REVIEW_REQUIRED"
      : spend ? "EXECUTED" : "POLICY_ALLOWED";
  await recordDecision({
    idea: "agentshield",
    counterparty: payee,
    jobId,
    memo: `${verdict}: contract policy ${check.ok ? "allowed" : "rejected"} (${check.reason}); risk ${risk.score}/100 ${risk.decision}${executionBlockedReason ? "; execution blocked pending explicit risk acknowledgement" : ""}`,
  });

  return {
    policy: { allowed: check.ok, reason: check.reason },
    risk,
    execution: {
      requested: Boolean(params.execute),
      executed: Boolean(spend),
      blockedReason: executionBlockedReason,
      riskOverrideUsed: Boolean(spend && riskOverrideUsed),
      ...(spend ? { txHash: spend.txHash, explorerUrl: spend.explorerUrl } : {}),
    },
    verdict,
  };
}

// ---------------------------------------------------------------------------
// HireWire
// ---------------------------------------------------------------------------

export async function hireWireCreate(params: { spec: string; reward: string; deadlineHours?: number }) {
  const client = getTachiClient();
  const provider = getTachi().address;
  const evaluator = client.address;
  const jobId = newId("hirewire");
  const jobId32 = id32(jobId);
  const reward = BigInt(params.reward);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + (params.deadlineHours ?? 24) * 3600);
  const specHash = id32(params.spec);
  const escrow = getAddress("JobEscrow");
  const token = getAddress("MockToken");

  const approval = await writeContractWithClient("MockToken", "approve", [escrow, reward]);
  await recordTachiGasCost("hirewire", approval, jobId);
  const create = await writeContractWithClient("JobEscrow", "createJob", [
    jobId32,
    provider,
    evaluator,
    token,
    reward,
    deadline,
    specHash,
  ]);
  await recordTachiGasCost("hirewire", create, jobId);
  const record = await saveJob({
    ...nowJob("hirewire"),
    id: jobId,
    status: "paid",
    target: params.spec,
    customer: client.address,
    amount: params.reward,
    asset: "TACHI_USDC",
    tachiTxId: create.txHash,
    tachiExplorerUrl: create.explorerUrl,
    evidence: { jobId32, provider, evaluator, reward: params.reward, deadline: deadline.toString() },
  });
  return { jobId, job: record, create, client: client.address, provider, evaluator };
}

export async function hireWireAction(params: { jobId: string; action: "accept" | "deliver" | "approve" | "status" }) {
  const jobId32 = id32(params.jobId);
  if (params.action === "status") {
    const job = await readContract<any>("JobEscrow", "getJob", [jobId32]);
    return { job: decodeEscrowJob(job) };
  }
  if (params.action === "accept") {
    const tx = await writeContract("JobEscrow", "acceptJob", [jobId32]);
    await recordTachiGasCost("hirewire", tx, params.jobId);
    await patchJob(params.jobId, { status: "running", tachiTxId: tx.txHash, tachiExplorerUrl: tx.explorerUrl });
    return { tx };
  }
  if (params.action === "deliver") {
    const deliverableHash = id32(`${params.jobId}:deliverable`);
    const tx = await writeContract("JobEscrow", "submitDelivery", [jobId32, deliverableHash]);
    await recordTachiGasCost("hirewire", tx, params.jobId);
    await patchJob(params.jobId, { status: "delivered", tachiTxId: tx.txHash, tachiExplorerUrl: tx.explorerUrl });
    return { tx, deliverableHash };
  }
  const tx = await writeContractWithClient("JobEscrow", "approve", [jobId32]);
  await recordTachiGasCost("hirewire", tx, params.jobId);
  await patchJob(params.jobId, { status: "approved", tachiTxId: tx.txHash, tachiExplorerUrl: tx.explorerUrl });

  // The escrow pays the provider and the fee recipient, both of which are the
  // agent in this deployment. Record the released amount as tUSDC revenue.
  let escrowRevenue: Awaited<ReturnType<typeof recordRevenue>> | undefined;
  try {
    const onchain = decodeEscrowJob(await readContract<any>("JobEscrow", "getJob", [jobId32]));
    const escrowAmount = BigInt(onchain.amount);
    if (escrowAmount > 0n) {
      escrowRevenue = await recordRevenue({
        idea: "hirewire",
        amount: formatToken(escrowAmount),
        asset: "TACHI_USDC",
        counterparty: onchain.client || "external customer",
        jobId: params.jobId,
        txId: tx.txHash,
        explorerUrl: tx.explorerUrl,
        memo: "escrow released to provider + protocol fee",
      });
    }
  } catch {
    // The escrow transfer already succeeded; the ledger line is best-effort.
  }
  let cost: { txId: string; explorerUrl: string } | undefined;
  let costWarning: string | undefined;
  if (has("SUBCONTRACTOR_ACCOUNT_ID")) {
    try {
      cost = await transferHbar({
        fromId: agentAccountId(),
        fromKey: agentKey(),
        toId: process.env.SUBCONTRACTOR_ACCOUNT_ID!,
        amountTinybar: SUBCONTRACTOR_COST_TINYBAR,
        memo: `am:hirewire:sub:${params.jobId}`,
      });
      await recordCost({
        idea: "hirewire",
        amount: tinybarToHbar(SUBCONTRACTOR_COST_TINYBAR),
        asset: "HBAR",
        counterparty: process.env.SUBCONTRACTOR_ACCOUNT_ID!,
        jobId: params.jobId,
        txId: cost.txId,
        explorerUrl: cost.explorerUrl,
        memo: "subcontractor paid after delivery approval",
      });
    } catch (err) {
      costWarning = err instanceof Error ? err.message : String(err);
      await recordDecision({
        idea: "hirewire",
        counterparty: process.env.SUBCONTRACTOR_ACCOUNT_ID!,
        jobId: params.jobId,
        memo: `subcontractor payment failed after escrow release: ${costWarning}`,
      });
    }
  }
  let reputation: Awaited<ReturnType<typeof writeContract>> | undefined;
  try {
    reputation = await writeContract("AgentRegistry", "recordJob", [id32("hirewire"), 5n]);
    await recordTachiGasCost("hirewire", reputation, params.jobId);
  } catch {
    // The registry is optional for the demo; the escrow result is already real.
  }
  const decision = await treasuryDecision("hirewire");
  return { tx, escrowRevenue, cost, costWarning, reputation, decision };
}

// ---------------------------------------------------------------------------
// SignalFoundry
// ---------------------------------------------------------------------------

export async function signalFoundryFlow(params: {
  pair: string;
  payment: { txId: string; explorerUrl: string; payer?: string };
  jobId?: string;
  signal?: SignalDraft;
}) {
  const jobId = params.jobId ?? newId("signal");

  // Fetch the market data before recognizing revenue. The API route also does
  // this as a preflight so a paid request does not consume a payment when both
  // public providers are down.
  const signal = params.signal ?? (await generateSignal(params.pair));
  const price = priceTinybarFor("signalfoundry");
  const job: JobRecord = {
    ...nowJob("signalfoundry"),
    id: jobId,
    status: "paid",
    target: params.pair,
    customer: params.payment.payer,
    amount: price.toString(),
    asset: "HBAR",
    paymentTxId: params.payment.txId,
    paymentExplorerUrl: params.payment.explorerUrl,
  };
  const claim = await claimJobForPayment(job, params.payment.txId);
  if (!claim.ok) {
    throw new Error(`Payment ${params.payment.txId} was already used by job ${claim.existing.id}`);
  }

  const revenue = await recordRevenue({
    idea: "signalfoundry",
    amount: tinybarToHbar(price),
    asset: "HBAR",
    counterparty: params.payment.payer ?? "external customer",
    jobId,
    txId: params.payment.txId,
    explorerUrl: params.payment.explorerUrl,
    memo: `signal sale: ${params.pair}`,
  });
  const costs = await payConfiguredCosts(jobId, "signalfoundry", { data: SIGNAL_DATA_COST_TINYBAR });
  const signalId = signal.contentHash.slice(2, 18);
  await saveSignal({
    id: signalId,
    pair: signal.pair,
    signal: signal.signal,
    confidence: signal.confidence,
    price: signal.price,
    change24h: signal.change24h,
    contentHash: signal.contentHash,
    source: signal.source,
    createdAt: new Date().toISOString(),
    hcsSequence: revenue.event.hcsSequence,
  });
  const anchor = await writeContract("ReceiptAnchor", "anchor", [
    id32(jobId),
    signal.contentHash,
    params.payment.txId,
    "signalfoundry",
  ]);
  await recordTachiGasCost("signalfoundry", anchor, jobId);
  let nft: Awaited<ReturnType<typeof mintReceipt>> | undefined;
  let nftWarning: string | undefined;
  try {
    nft = await mintReceipt(`am://s/${signal.contentHash}`);
    const mintFee = await transactionFeeTinybar(nft.txId).catch(() => undefined);
    if (mintFee && mintFee > 0n) await recordCost({ idea: "signalfoundry", amount: tinybarToHbar(mintFee), asset: "HBAR", counterparty: "Hedera network", jobId, txId: nft.txId, explorerUrl: nft.explorerUrl, memo: "signal receipt NFT mint fee" });
  } catch (err) {
    nftWarning = err instanceof Error ? err.message : String(err);
  }
  let transfer: { txId: string; explorerUrl: string } | undefined;
  if (nft?.serials?.[0]) {
    const delivery = await deliverReceipt(nft.serials[0]);
    transfer = delivery.transfer;
    if (delivery.warning) nftWarning = nftWarning ? `${nftWarning}; ${delivery.warning}` : delivery.warning;
  }
  await patchJob(jobId, {
    status: "delivered",
    tachiTxId: anchor.txHash,
    tachiExplorerUrl: anchor.explorerUrl,
    hcsSequence: revenue.event.hcsSequence,
  });
  const decision = await treasuryDecision("signalfoundry");
  return { jobId, signal, signalId, costs, anchor, nft, nftWarning, transfer, decision };
}

export async function signalFoundryPaidFlow(pair: string) {
  const signal = await generateSignal(pair);
  const amount = priceTinybarFor("signalfoundry");
  const paid = await payAndVerify("signalfoundry", amount);
  return {
    challenge: paid.challenge,
    payment: paid.payment,
    proof: paid.proof,
    result: await signalFoundryFlow({ pair, jobId: paid.challenge.jobId, payment: paid.proof, signal }),
  };
}

// ---------------------------------------------------------------------------
// RiskVault
// ---------------------------------------------------------------------------

export async function riskVaultDeposit(amount: string) {
  const client = getTachiClient();
  const approval = await writeContractWithClient("MockToken", "approve", [getAddress("RiskVault"), BigInt(amount)]);
  await recordTachiGasCost("riskvault", approval);
  const tx = await writeContractWithClient("RiskVault", "deposit", [BigInt(amount)]);
  await recordTachiGasCost("riskvault", tx);
  return { tx, client: client.address };
}

export async function riskVaultSetup(params: { target: string; maxPositionBps?: number }) {
  const tx1 = await writeContract("RiskVault", "setMandate", [BigInt(params.maxPositionBps ?? 2500), 1500n]);
  await recordTachiGasCost("riskvault", tx1);
  const tx2 = await writeContract("RiskVault", "setTarget", [params.target, true]);
  await recordTachiGasCost("riskvault", tx2);
  return { mandate: tx1, target: tx2 };
}

export async function riskVaultPropose(params: { target: string; amount: string; submit?: boolean; execute?: boolean }) {
  const target = params.target as `0x${string}`;
  const amount = BigInt(params.amount);
  const actionId = id32(newId("rv"));
  const check = await simulateContract("RiskVault", "propose", [actionId, target, amount, id32("rationale")]);
  if (!check.ok) {
    await recordDecision({
      idea: "riskvault",
      counterparty: target,
      memo: `REJECTED: ${check.reason}`,
    });
    return { verdict: "REJECTED", reason: check.reason };
  }
  if (!params.submit) {
    await recordDecision({ idea: "riskvault", counterparty: target, memo: `SIMULATED: ${formatToken(amount)} tUSDC action is within mandate` });
    return { verdict: "SIMULATED_ALLOWED", reason: "within mandate", gasEstimate: check.gasUsed };
  }
  const propose = await writeContract("RiskVault", "propose", [actionId, target, amount, id32("rationale")]);
  await recordTachiGasCost("riskvault", propose);
  let execute: Awaited<ReturnType<typeof writeContract>> | undefined;
  if (params.execute === true) {
    execute = await writeContract("RiskVault", "execute", [actionId]);
    await recordTachiGasCost("riskvault", execute);
  }
  await recordDecision({
    idea: "riskvault",
    counterparty: target,
    memo: `ALLOWED: ${formatToken(amount)} tUSDC proposed${execute ? " and executed" : ""}`,
  });
  return { verdict: "ALLOWED", propose, execute, actionId };
}

export async function riskVaultState() {
  const vault = getAddress("RiskVault");
  const [totalDeposits, totalAllocated, maxPositionBps, maxDrawdownBps, balance] = await Promise.all([
    readContract<bigint>("RiskVault", "totalDeposits"),
    readContract<bigint>("RiskVault", "totalAllocated"),
    readContract<bigint>("RiskVault", "maxPositionBps"),
    readContract<bigint>("RiskVault", "maxDrawdownBps"),
    readContract<bigint>("MockToken", "balanceOf", [vault]),
  ]);
  return { totalDeposits, totalAllocated, maxPositionBps, maxDrawdownBps, balance };
}
