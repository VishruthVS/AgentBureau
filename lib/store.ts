import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

export type IdeaId = "agentbureau" | "agentshield" | "hirewire" | "signalfoundry" | "riskvault";
export type LedgerType = "revenue" | "cost" | "capital" | "decision" | "delivery" | "refund";

export interface LedgerEvent {
  id: string;
  ts: string;
  idea: IdeaId;
  type: LedgerType;
  amount: string;
  asset: "HBAR" | "TACHI_USDC" | "TACHI_SATS";
  counterparty: string;
  jobId?: string;
  txId?: string;
  explorerUrl?: string;
  memo: string;
  hcsSequence?: number;
  hcsStatus?: "pending" | "confirmed" | "failed" | "not_applicable";
}

export interface JobRecord {
  id: string;
  idea: IdeaId;
  status: "created" | "paid" | "running" | "delivered" | "approved" | "rejected" | "failed";
  target?: string;
  customer?: string;
  amount?: string;
  asset?: "HBAR" | "TACHI_USDC" | "TACHI_SATS";
  paymentTxId?: string;
  paymentExplorerUrl?: string;
  tachiTxId?: string;
  tachiExplorerUrl?: string;
  hcsSequence?: number;
  reportId?: string;
  evidence?: Record<string, unknown>;
  error?: string;
  stage?: "claimed" | "revenue_recorded" | "costs_pending" | "costs_recorded" | "report_saved" | "anchored" | "nft_minted" | "delivered";
  receiptSerial?: number;
  receiptTransferTxId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReportRecord {
  id: string;
  target: string;
  markdown: string;
  score: number;
  evidence: Record<string, unknown>;
  contentHash: string;
  createdAt: string;
  tachiTxId?: string;
  tachiExplorerUrl?: string;
  hcsSequence?: number;
  receiptSerial?: number;
  inferenceCostHbar?: string;
}

export interface SignalRecord {
  id: string;
  pair: string;
  signal: "long" | "short" | "neutral";
  confidence: number;
  price: number;
  change24h: number;
  contentHash: string;
  source: string;
  createdAt: string;
  tachiTxId?: string;
  tachiExplorerUrl?: string;
  hcsSequence?: number;
}

interface StoreData {
  jobs: Record<string, JobRecord>;
  reports: Record<string, ReportRecord>;
  signals: Record<string, SignalRecord>;
  ledger: LedgerEvent[];
  meta: Record<string, unknown>;
}

const DATA_DIR = path.join(process.env.VERCEL ? "/tmp" : process.cwd(), "agentbureau-data");
const STORE_PATH = path.join(DATA_DIR, "store.json");
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/+$/, "");
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const REDIS_PREFIX = process.env.UPSTASH_REDIS_PREFIX ?? (process.env.VERCEL ? "agentbureau:prod:" : "agentbureau:dev:");
const STORE_KEY = `${REDIS_PREFIX}store`;
const LOCK_KEY = `${REDIS_PREFIX}lock`;
const hasRedis = Boolean(REDIS_URL && REDIS_TOKEN);

const EMPTY: StoreData = { jobs: {}, reports: {}, signals: {}, ledger: [], meta: {} };

let queue: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => undefined);
  return next;
}

async function redisCommand(command: Array<string | number>): Promise<any> {
  if (!REDIS_URL || !REDIS_TOKEN) throw new Error("Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN for durable Vercel storage.");
  const response = await fetch(REDIS_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${REDIS_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  const payload = await response.json();
  if (!response.ok || payload.error) throw new Error(`Upstash Redis: ${payload.error ?? response.statusText}`);
  return payload.result;
}

function normalizeStore(value: Partial<StoreData> | null | undefined): StoreData {
  return { jobs: value?.jobs ?? {}, reports: value?.reports ?? {}, signals: value?.signals ?? {}, ledger: value?.ledger ?? [], meta: value?.meta ?? {} };
}

async function readStore(): Promise<StoreData> {
  if (hasRedis) {
    const raw = await redisCommand(["GET", STORE_KEY]);
    return normalizeStore(raw ? JSON.parse(raw) as Partial<StoreData> : undefined);
  }
  if (process.env.VERCEL) throw new Error("Durable store is required on Vercel. Configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.");
  try {
    const raw = await fs.readFile(STORE_PATH, "utf8");
    return normalizeStore(JSON.parse(raw) as Partial<StoreData>);
  } catch {
    return normalizeStore(undefined);
  }
}

async function writeStore(data: StoreData): Promise<void> {
  if (hasRedis) {
    await redisCommand(["SET", STORE_KEY, JSON.stringify(data)]);
    return;
  }
  if (process.env.VERCEL) throw new Error("Durable store is required on Vercel. Configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.");
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${STORE_PATH}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
  await fs.rename(tmp, STORE_PATH);
}

async function withDistributedLock<T>(fn: () => Promise<T>): Promise<T> {
  if (!hasRedis) return fn();
  const token = crypto.randomUUID();
  let acquired = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    const result = await redisCommand(["SET", LOCK_KEY, token, "NX", "PX", 30_000]);
    if (result === "OK") { acquired = true; break; }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!acquired) throw new Error("Timed out waiting for the AgentBureau store lock; retry the request.");
  try {
    return await fn();
  } finally {
    await redisCommand(["EVAL", "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end", 1, LOCK_KEY, token]);
  }
}

export async function getStoreStatus(): Promise<{ backend: "upstash-redis" | "json-file"; configured: boolean; ready: boolean; error?: string }> {
  if (hasRedis) {
    try {
      const response = await redisCommand(["PING"]);
      if (response !== "PONG") throw new Error("Unexpected Redis ping response");
      return { backend: "upstash-redis", configured: true, ready: true };
    } catch {
      return { backend: "upstash-redis", configured: true, ready: false, error: "Upstash connection failed; check the REST URL and token." };
    }
  }
  if (process.env.VERCEL) {
    return { backend: "upstash-redis", configured: false, ready: false, error: "Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN." };
  }
  return { backend: "json-file", configured: false, ready: true };
}

export async function getStore(): Promise<StoreData> {
  return readStore();
}

export async function mutateStore<T>(fn: (data: StoreData) => T | Promise<T>): Promise<T> {
  return withLock(() => withDistributedLock(async () => {
    const data = await readStore();
    const result = await fn(data);
    await writeStore(data);
    return result;
  }));
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}

export function sha256Hex(input: string): string {
  return `0x${crypto.createHash("sha256").update(input).digest("hex")}`;
}

export async function appendLedger(event: Omit<LedgerEvent, "id" | "ts"> & { id?: string; ts?: string }): Promise<LedgerEvent> {
  return mutateStore((data) => {
    const full: LedgerEvent = {
      ...event,
      id: event.id ?? newId("evt"),
      ts: event.ts ?? new Date().toISOString(),
    };
    data.ledger.push(full);
    return full;
  });
}

export async function updateLedgerEvent(id: string, patch: Partial<LedgerEvent>): Promise<void> {
  await mutateStore((data) => {
    const index = data.ledger.findIndex((e) => e.id === id);
    if (index >= 0) data.ledger[index] = { ...data.ledger[index], ...patch };
  });
}

export async function saveJob(job: JobRecord): Promise<JobRecord> {
  return mutateStore((data) => {
    data.jobs[job.id] = { ...job, updatedAt: new Date().toISOString() };
    return data.jobs[job.id];
  });
}

export async function patchJob(id: string, patch: Partial<JobRecord>): Promise<JobRecord | undefined> {
  return mutateStore((data) => {
    if (!data.jobs[id]) return undefined;
    data.jobs[id] = { ...data.jobs[id], ...patch, updatedAt: new Date().toISOString() };
    return data.jobs[id];
  });
}

/** Reject a replayed Hedera payment before it can create a second revenue line. */
export async function findJobByPayment(txId: string): Promise<JobRecord | undefined> {
  const data = await readStore();
  return Object.values(data.jobs).find((job) => job.paymentTxId === txId);
}

/**
 * Atomically claim a payment for a job. Two concurrent requests carrying the
 * same transaction id cannot both create a revenue line.
 */
export async function claimJobForPayment(
  job: JobRecord,
  paymentTxId: string,
): Promise<{ ok: true; job: JobRecord } | { ok: false; existing: JobRecord }> {
  return mutateStore((data) => {
    const existing = Object.values(data.jobs).find((row) => row.paymentTxId === paymentTxId || row.id === job.id);
    if (existing) return { ok: false as const, existing };
    data.jobs[job.id] = { ...job, updatedAt: new Date().toISOString() };
    return { ok: true as const, job: data.jobs[job.id] };
  });
}

export async function getReport(id: string): Promise<ReportRecord | undefined> {
  const data = await readStore();
  return data.reports[id];
}

export async function saveReport(report: ReportRecord): Promise<ReportRecord> {
  return mutateStore((data) => {
    data.reports[report.id] = report;
    return report;
  });
}

export async function patchReport(id: string, patch: Partial<ReportRecord>): Promise<ReportRecord | undefined> {
  return mutateStore((data) => {
    if (!data.reports[id]) return undefined;
    data.reports[id] = { ...data.reports[id], ...patch };
    return data.reports[id];
  });
}

export async function saveSignal(signal: SignalRecord): Promise<SignalRecord> {
  return mutateStore((data) => {
    data.signals[signal.id] = signal;
    return signal;
  });
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await mutateStore((data) => {
    data.meta[key] = value;
  });
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const data = await readStore();
  return data.meta[key] as T | undefined;
}

export function summarize(events: LedgerEvent[]) {
  let revenue = 0;
  let cost = 0;
  let capital = 0;
  let tachiSatsCost = 0;
  for (const event of events) {
    const amount = Number(event.amount);
    if (!Number.isFinite(amount)) continue;
    if (event.asset === "HBAR") {
      if (event.type === "revenue") revenue += amount;
      if (event.type === "cost") cost += amount;
      if (event.type === "capital") capital += amount;
    }
    if (event.asset === "TACHI_SATS" && event.type === "cost") tachiSatsCost += amount;
  }
  return {
    revenue: Number(revenue.toFixed(8)),
    cost: Number(cost.toFixed(8)),
    capital: Number(capital.toFixed(8)),
    grossProfit: Number((revenue - cost).toFixed(8)),
    margin: revenue > 0 ? Number(((revenue - cost) / revenue).toFixed(4)) : 0,
    tachiSatsCost: Number(tachiSatsCost.toFixed(0)),
    events: events.length,
  };
}
