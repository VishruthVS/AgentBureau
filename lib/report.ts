import { getAccountInfo, getAccountTokens, getAccountTransactions, getTokenInfo, getTokenTransfers, hashscanTx } from "./hedera";
import { sha256Hex } from "./store";

export interface EvidenceItem {
  label: string;
  value: string;
  url?: string;
}

export interface ScoreFactor {
  name: string;
  weight: number;
  score?: number;
  rationale: string;
}

export interface ScoreModel {
  version: "agentbureau-hedera-v3";
  meaning: "higher_is_healthier";
  coverage: number;
  confidence: "low" | "medium" | "high";
  factors: ScoreFactor[];
}

export interface ReportDraft {
  target: string;
  score: number;
  verdict: "low" | "medium" | "high" | "critical";
  scoreModel: ScoreModel;
  markdown: string;
  evidence: {
    target: string;
    collectedAt: string;
    scoreModel: ScoreModel;
    items: EvidenceItem[];
    raw: Record<string, unknown>;
  };
  contentHash: string;
  inferenceCostHbar?: string;
}

function clamp(value: number, min = 0, max = 100) {
  return Math.max(min, Math.min(max, value));
}

function verdictFor(score: number) {
  if (score >= 75) return "low" as const;
  if (score >= 50) return "medium" as const;
  if (score >= 25) return "high" as const;
  return "critical" as const;
}

function buildScoreModel(factors: ScoreFactor[]): ScoreModel & { score: number } {
  const totalWeight = factors.reduce((sum, factor) => sum + factor.weight, 0);
  const assessed = factors.filter((factor) => Number.isFinite(factor.score));
  const observedWeight = assessed.reduce((sum, factor) => sum + factor.weight, 0);
  const weightedMean = observedWeight
    ? assessed.reduce((sum, factor) => sum + (factor.score ?? 50) * factor.weight, 0) / observedWeight
    : 50;
  const coverage = totalWeight ? observedWeight / totalWeight : 0;
  // Missing evidence pulls the result back toward neutral rather than being
  // treated as either safe or unsafe.
  const score = Math.round(weightedMean * coverage + 50 * (1 - coverage));
  const confidence = coverage >= 0.9 && assessed.length >= 3 ? "high" : coverage >= 0.6 && assessed.length >= 2 ? "medium" : "low";
  return { version: "agentbureau-hedera-v3", meaning: "higher_is_healthier", coverage: Math.round(coverage * 100), confidence, factors, score };
}

function ageDays(value: unknown): number | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const numeric = Number(value);
  const timestamp = Number.isFinite(numeric) && numeric > 100_000_000
    ? numeric * 1000
    : Date.parse(String(value));
  return Number.isFinite(timestamp) ? Math.max(0, (Date.now() - timestamp) / 86_400_000) : undefined;
}

function hasKey(value: unknown): boolean {
  if (value === null || value === undefined || value === false) return false;
  if (typeof value === "string") return !["", "0", "null", "undefined", "\u0000"].includes(value.trim());
  return true;
}

function txCounterparties(transactions: any[], target: string): string[] {
  const counterparties = new Set<string>();
  for (const tx of transactions) {
    for (const transfer of tx.transfers ?? []) {
      const id = String(transfer.account ?? "");
      if (id && id !== target) counterparties.add(id);
    }
    for (const transfer of tx.token_transfers ?? []) {
      const id = String(transfer.account ?? "");
      if (id && id !== target) counterparties.add(id);
    }
  }
  return [...counterparties];
}

async function hederaEvidence(target: string): Promise<{ items: EvidenceItem[]; raw: Record<string, unknown>; factors: ScoreFactor[] }> {
  const items: EvidenceItem[] = [];
  const raw: Record<string, unknown> = {};
  const factors: ScoreFactor[] = [];
  const tokenLookup = await getTokenInfo(target).catch(() => undefined);
  const isTokenId = !!tokenLookup;

  if (isTokenId) {
    const token = tokenLookup;
    raw.token = token;
    const transfers = await getTokenTransfers(target, 100).catch(() => undefined);
    const treasuryId = token.treasury_account_id ? String(token.treasury_account_id) : undefined;
    const tokenKeys = ["admin_key", "supply_key", "freeze_key", "kyc_key", "wipe_key", "pause_key"];
    const presentKeys = tokenKeys.filter((key) => hasKey(token[key]));
    const riskyKeys = ["admin_key", "wipe_key", "pause_key", "freeze_key", "kyc_key"].filter((key) => hasKey(token[key]));
    items.push({ label: "Hedera token", value: `${token.name ?? "Unknown"} (${token.symbol ?? "?"}), ${token.type ?? "type unknown"}` });
    items.push({ label: "Supply", value: `${token.total_supply ?? "unknown"} / ${token.max_supply ?? "no finite cap reported"} (decimals: ${token.decimals ?? "unknown"})` });
    items.push({ label: "Control keys", value: presentKeys.length ? presentKeys.join(", ") : "no listed control keys" });
    items.push({ label: "Treasury", value: treasuryId ?? "unknown" });
    items.push({ label: "Token status", value: `deleted=${Boolean(token.deleted)}; pause=${token.pause_status ?? "not reported"}; freeze default=${token.freeze_default ?? "not reported"}` });
    if (transfers) {
      const holders = new Set(transfers.map((row) => String(row.account ?? "")).filter(Boolean));
      items.push({ label: "Recent token transfers", value: `${transfers.length} transfer records in the latest Mirror Node sample; ${holders.size} distinct accounts represented` });
      for (const [index, transfer] of transfers.slice(0, 5).entries()) {
        const txId = transfer.transaction_id;
        items.push({ label: `Token transfer ${index + 1}`, value: `${transfer.account ?? "unknown account"} · ${transfer.amount ?? "amount unknown"} · ${transfer.timestamp ?? "time unknown"}`, ...(txId ? { url: hashscanTx(String(txId)) } : {}) });
      }
      raw.tokenTransfers = transfers;
      factors.push({ name: "Recent transfer activity", weight: 25, score: transfers.length ? transfers.length >= 20 ? 70 : 60 : 50, rationale: `${transfers.length} recent transfer records sampled; volume is descriptive and does not establish legitimacy` });
    } else {
      factors.push({ name: "Recent transfer activity", weight: 25, rationale: "Token transfer history could not be retrieved" });
    }
    const finiteSupply = token.max_supply !== undefined && token.max_supply !== null && String(token.max_supply) !== "0";
    factors.push({ name: "Administrative control exposure", weight: 25, score: clamp(85 - riskyKeys.length * 12 - (hasKey(token.supply_key) ? 8 : 0)), rationale: riskyKeys.length ? `Active control keys reported: ${riskyKeys.join(", ")}; these enable control but do not prove misuse` : "No listed freeze, KYC, wipe, pause or admin key reported" });
    factors.push({ name: "Supply policy visibility", weight: 20, score: finiteSupply ? 70 : 45, rationale: finiteSupply ? `Finite max supply reported (${token.max_supply})` : "No finite maximum supply reported; circulating supply changes may still be authorized" });
    factors.push({ name: "Treasury visibility", weight: 20, score: treasuryId ? 65 : 35, rationale: treasuryId ? `Treasury ${treasuryId} is identified; its ownership and beneficial control were not verified` : "Treasury account was not identified" });
    const isDeleted = Boolean(token.deleted);
    const isPaused = String(token.pause_status ?? "").toUpperCase() === "PAUSED";
    const statusScore = isDeleted ? 0 : isPaused ? 25 : token.freeze_default === true ? 45 : 70;
    factors.push({ name: "Token operating status", weight: 10, score: statusScore, rationale: isDeleted ? "Mirror Node reports the token deleted" : isPaused ? "Mirror Node reports the token paused" : token.freeze_default === true ? "Token defaults newly associated accounts to frozen" : "No deleted/paused state or freeze-by-default signal reported" });
    items.push({ label: "HashScan token", value: "Open token", url: `https://hashscan.io/testnet/token/${target}` });
    return { items, raw, factors };
  }

  const account = await getAccountInfo(target);
  raw.account = account;
  const [transactions, tokens] = await Promise.all([
    getAccountTransactions(target, 100).catch(() => undefined),
    getAccountTokens(target, 100).catch(() => undefined),
  ]);
  const hbarTinybars = BigInt(String(account.balance?.balance ?? 0));
  const hbar = `${hbarTinybars / 100_000_000n}.${(hbarTinybars % 100_000_000n).toString().padStart(8, "0")}`;
  const age = ageDays(account.created_timestamp);
  items.push({ label: "Hedera account", value: String(account.account ?? target), url: `https://hashscan.io/testnet/account/${target}` });
  items.push({ label: "Current HBAR balance", value: `${hbar} HBAR` });
  items.push({ label: "Key structure", value: `Mirror Node key type: ${account.key?._type ?? account.key?.type ?? "unknown"}; threshold/signers are not analyzed` });
  items.push({ label: "Created", value: account.created_timestamp ?? "unknown" });
  factors.push({ name: "Account age", weight: 20, score: age === undefined ? undefined : age < 30 ? 40 : age < 180 ? 55 : age < 365 ? 65 : 75, rationale: age === undefined ? "Account creation time unavailable" : `Approximately ${Math.floor(age)} days old; age is a weak context signal, not proof of trust` });
  factors.push({ name: "Key policy visibility", weight: 20, rationale: `Mirror Node key type is ${account.key?._type ?? account.key?.type ?? "unknown"}; key hierarchy, signer independence and custody were not verified` });
  if (transactions) {
    raw.transactions = transactions;
    const counterparties = txCounterparties(transactions, target);
    const successful = transactions.filter((tx) => String(tx.result ?? "").toUpperCase() === "SUCCESS").length;
    const firstTimestamp = transactions[0]?.consensus_timestamp;
    let incoming = 0n;
    let outgoing = 0n;
    for (const tx of transactions) {
      for (const transfer of tx.transfers ?? []) {
        if (String(transfer.account) !== target) continue;
        const amount = BigInt(String(transfer.amount ?? 0));
        if (amount > 0n) incoming += amount;
        else outgoing += -amount;
      }
    }
    const formatHbar = (tinybars: bigint) => `${tinybars / 100_000_000n}.${(tinybars % 100_000_000n).toString().padStart(8, "0")}`;
    items.push({ label: "Recent transaction sample", value: `${transactions.length} transactions; ${successful} successful in the latest sample of up to 100` });
    items.push({ label: "Sampled HBAR transfers", value: `${formatHbar(incoming)} HBAR in / ${formatHbar(outgoing)} HBAR out (sample only; excludes token value)` });
    for (const [index, tx] of transactions.slice(0, 5).entries()) {
      const txId = String(tx.transaction_id ?? "");
      if (!txId) continue;
      items.push({ label: `Recent transaction ${index + 1}`, value: `${tx.name ?? "transaction"} · ${tx.result ?? "status unknown"} · ${tx.consensus_timestamp ?? "time unknown"}`, url: hashscanTx(txId) });
    }
    items.push({ label: "Distinct counterparties", value: `${counterparties.length} accounts in the sampled HBAR and HTS transfer records` });
    items.push({ label: "Latest activity", value: firstTimestamp ?? "no transaction timestamp returned" });
    factors.push({ name: "Transaction history availability", weight: 25, score: transactions.length >= 20 ? 75 : transactions.length >= 5 ? 65 : transactions.length ? 55 : 45, rationale: `${transactions.length} recent transactions sampled; this endpoint is a bounded window, not a complete forensic review` });
    factors.push({ name: "Counterparty diversity", weight: 20, score: counterparties.length >= 10 ? 70 : counterparties.length >= 4 ? 65 : counterparties.length >= 2 ? 55 : 45, rationale: `${counterparties.length} distinct transfer counterparties in the sample; concentration can be normal for treasuries and services` });
  } else {
    factors.push({ name: "Transaction history availability", weight: 25, rationale: "Mirror Node transaction history could not be retrieved" });
    factors.push({ name: "Counterparty diversity", weight: 20, rationale: "Counterparty analysis unavailable because transaction history could not be retrieved" });
  }
  if (tokens) {
    raw.tokenRelationships = tokens;
    const liveTokens = tokens.filter((row) => !row.balance || Number(row.balance) > 0);
    items.push({ label: "HTS token relationships", value: `${tokens.length} token relationships in the latest sample; ${liveTokens.length} with reported non-zero or unknown balance` });
    for (const [index, holding] of tokens.slice(0, 10).entries()) {
      const tokenId = String(holding.token_id ?? "unknown");
      const decimals = Number(holding.decimals ?? 0);
      const balance = BigInt(String(holding.balance ?? 0));
      const divisor = 10n ** BigInt(Math.max(0, Math.min(decimals, 18)));
      const displayBalance = `${balance / divisor}.${(balance % divisor).toString().padStart(Number(divisor.toString().length - 1), "0")}`;
      items.push({ label: `HTS holding ${index + 1}`, value: `${tokenId}: ${displayBalance}`, ...(tokenId !== "unknown" ? { url: `https://hashscan.io/testnet/token/${tokenId}` } : {}) });
    }
    factors.push({ name: "HTS exposure visibility", weight: 15, score: tokens.length >= 100 ? 55 : 65, rationale: `${tokens.length} token relationships returned (maximum sample 100); token risk is contextual and requires token-level review` });
  } else {
    factors.push({ name: "HTS exposure visibility", weight: 15, rationale: "Account token relationships could not be retrieved" });
  }
  return { items, raw, factors };
}

export async function validateReportTarget(target: string): Promise<void> {
  const normalized = target.trim();
  if (!/^0\.0\.\d+$/.test(normalized)) throw new Error("Enter a Hedera account ID or token ID in 0.0.x format.");
  try {
    await getTokenInfo(normalized);
    return;
  } catch (tokenError) {
    try {
      await getAccountInfo(normalized);
      return;
    } catch (accountError) {
      const errors = [tokenError, accountError].filter((error) => error instanceof Error).map((error) => (error as Error).message);
      if (errors.some((message) => /Mirror Node (4\d\d|5\d\d)|fetch failed|timeout|abort/i.test(message))) {
        throw new Error("Hedera Mirror Node is temporarily unavailable. Try again before paying.");
      }
      throw new Error("No Hedera account or token was found for that ID on testnet.");
    }
  }
}

export async function collectEvidence(target: string): Promise<{
  items: EvidenceItem[];
  raw: Record<string, unknown>;
  score: number;
  scoreModel: ScoreModel;
}> {
  const normalized = target.trim();
  if (!/^0\.0\.\d+$/.test(normalized)) throw new Error("Enter a Hedera account ID or token ID in 0.0.x format.");
  const evidence = await hederaEvidence(normalized);
  const scoreModel = buildScoreModel(evidence.factors);
  return { ...evidence, score: scoreModel.score, scoreModel };
}

function deterministicMarkdown(target: string, score: number, verdict: string, items: EvidenceItem[], scoreModel: ScoreModel) {
  const lines = [
    `# Due-diligence report: ${target}`,
    "",
    `**Safety indicator (heuristic):** ${score}/100 — higher means more favorable observed signals; ${verdict.toUpperCase()} observed risk`,
    `**Generated:** ${new Date().toISOString()}`,
    "",
    "## Verdict",
    verdict === "low"
      ? "The observable signals are healthy. Start with small limits and monitor for changes."
      : verdict === "medium"
        ? "The target is usable with explicit limits. Verify custody and admin keys before larger exposure."
        : "Do not transact without a manual review and hard spending caps.",
    "",
    `**Model:** ${scoreModel.version}; ${scoreModel.coverage}% evidence coverage; ${scoreModel.confidence} confidence.`,
    "",
    "## Score factors",
    ...scoreModel.factors.map((factor) => `- **${factor.name} (${factor.weight}% weight):** ${factor.score === undefined ? "not assessed" : `${factor.score}/100`} — ${factor.rationale}`),
    "",
    "## Evidence",
    ...items.map((i) => `- **${i.label}:** ${i.value}${i.url ? ` (${i.url})` : ""}`),
    "",
  ];
  lines.push("## Recommended limits");
  lines.push(`- Per transaction: ${score >= 75 ? "5%" : score >= 50 ? "2%" : "0.5%"} of treasury`);
  lines.push(`- Daily: ${score >= 75 ? "15%" : score >= 50 ? "5%" : "1%"} of treasury`);
  lines.push("- Counterparty allowlist: required");
  lines.push("- Cooldown: 15 minutes between payments");
  lines.push("");
  lines.push("## Limitations");
  lines.push("AgentBureau Hedera v3 is a deterministic, hand-weighted indicator, not machine learning, a calibrated probability, security audit or comprehensive forensic review. It uses a bounded recent transaction sample and public Mirror Node account/token metadata. Missing evidence pulls the indicator toward neutral and lowers confidence. Account age and counterparty diversity are weak context signals, not proof of trust or wrongdoing. It cannot establish beneficial ownership, intent, or off-chain facts; it is not financial advice.");
  return lines.join("\n");
}

async function llmMarkdown(target: string, score: number, verdict: string, scoreModel: ScoreModel, items: EvidenceItem[]): Promise<{ markdown: string; costHbar: string } | undefined> {
  if (!process.env.OPENAI_API_KEY) return undefined;
  const inputRateRaw = process.env.OPENAI_INPUT_HBAR_PER_1K_TOKENS;
  const outputRateRaw = process.env.OPENAI_OUTPUT_HBAR_PER_1K_TOKENS;
  if (!inputRateRaw?.trim() || !outputRateRaw?.trim()) return undefined;
  const inputRate = Number(inputRateRaw);
  const outputRate = Number(outputRateRaw);
  if (!(inputRate >= 0) || !(outputRate >= 0) || !Number.isFinite(inputRate) || !Number.isFinite(outputRate)) return undefined;
  const prompt = `You are a due-diligence analyst for agentic markets. Write a concise, evidence-first report.
Target: ${target}
Computed safety indicator: ${score}/100 (${verdict} risk; higher is healthier)
Computed score model: ${JSON.stringify(scoreModel)}
Evidence: ${JSON.stringify(items)}
Write only a concise evidence-based commentary. Do not recalculate, reinterpret, or contradict the computed indicator, confidence, factor scores, or coverage. Do not present unavailable checks as completed. Do not invent facts.`;
  const res = await fetch(`${process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1"}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
      messages: [
        { role: "system", content: "You write precise, skeptical due-diligence reports. Never invent evidence." },
        { role: "user", content: prompt },
      ],
      temperature: 0.2,
    }),
  });
  if (!res.ok) return undefined;
  const data = await res.json();
  const text = data.choices?.[0]?.message?.content;
  const usage = data.usage;
  if (typeof text !== "string" || text.length <= 100 || !usage || !Number.isFinite(usage.prompt_tokens) || !Number.isFinite(usage.completion_tokens)) return undefined;
  const cost = (usage.prompt_tokens * inputRate + usage.completion_tokens * outputRate) / 1000;
  return { markdown: text, costHbar: cost.toFixed(8) };
}

export async function generateReport(target: string): Promise<ReportDraft> {
  const evidence = await collectEvidence(target);
  const verdict = verdictFor(evidence.score);
  const llm = await llmMarkdown(target, evidence.score, verdict, evidence.scoreModel, evidence.items).catch(() => undefined);
  const canonical = deterministicMarkdown(target, evidence.score, verdict, evidence.items, evidence.scoreModel);
  const narrative = llm ? `${canonical}\n\n## Additional AI commentary\n\n${llm.markdown}` : canonical;
  const contentHash = sha256Hex(
    JSON.stringify({ target, score: evidence.score, verdict, scoreModel: evidence.scoreModel, markdown: narrative }),
  );
  return {
    target,
    score: evidence.score,
    verdict,
    scoreModel: evidence.scoreModel,
    markdown: narrative,
    evidence: {
      target,
      scoreModel: evidence.scoreModel,
      collectedAt: new Date().toISOString(),
      items: evidence.items,
      raw: evidence.raw,
    },
    contentHash,
    inferenceCostHbar: llm?.costHbar,
  };
}
