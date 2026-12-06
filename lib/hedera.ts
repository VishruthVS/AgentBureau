import {
  AccountId,
  Client,
  Hbar,
  MirrorNodeAccountBalanceQuery,
  PrivateKey,
  PublicKey,
  TokenCreateTransaction,
  TokenAssociateTransaction,
  TokenMintTransaction,
  TokenSupplyType,
  TokenType,
  TopicCreateTransaction,
  TopicMessageSubmitTransaction,
  TransferTransaction,
} from "@hiero-ledger/sdk";
import { assertTestnet, requireEnv } from "./env";
import { parseHederaPrivateKey } from "./keys";

export const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
export const HASHSCAN = "https://hashscan.io/testnet";

let cachedClient: Client | undefined;

export function getClient(): Client {
  assertTestnet();
  if (cachedClient) return cachedClient;
  const accountId = AccountId.fromString(requireEnv("HEDERA_ACCOUNT_ID"));
  const key = parseHederaPrivateKey(requireEnv("HEDERA_PRIVATE_KEY"));
  cachedClient = Client.forTestnet().setOperator(accountId, key);
  return cachedClient;
}

export function agentAccountId(): string {
  return requireEnv("HEDERA_ACCOUNT_ID");
}

export function agentKey(): PrivateKey {
  return parseHederaPrivateKey(requireEnv("HEDERA_PRIVATE_KEY"));
}

export async function accountBalanceHbar(accountId = agentAccountId()): Promise<string> {
  const client = getClient();
  const balance = await new MirrorNodeAccountBalanceQuery()
    .setAccountId(AccountId.fromString(accountId))
    .execute(client);
  const tinybars = BigInt(balance.hbars.toTinybars().toString());
  const sign = tinybars < 0n ? "-" : "";
  const absolute = tinybars < 0n ? -tinybars : tinybars;
  const whole = absolute / 100_000_000n;
  const fraction = (absolute % 100_000_000n).toString().padStart(8, "0");
  // Keep this machine-readable: callers use Number(balance) for treasury policy.
  return `${sign}${whole}.${fraction}`;
}

export function hashscanTx(txId: string): string {
  // The transaction id contains "@" and ".". Both are valid in a path segment,
  // and HashScan expects the human-readable form.
  return `${HASHSCAN}/transaction/${txId}`;
}

export function hashscanAccount(accountId: string): string {
  return `${HASHSCAN}/account/${accountId}`;
}

export interface HederaTxResult {
  txId: string;
  status: string;
  explorerUrl: string;
  topicId?: string;
  tokenId?: string;
  serials?: number[];
  sequence?: number;
}

export async function transferHbar(params: {
  fromId: string;
  fromKey: PrivateKey;
  toId: string;
  amountTinybar: bigint;
  memo: string;
}): Promise<HederaTxResult> {
  if (params.amountTinybar <= 0n) throw new Error("HBAR transfer amount must be positive");
  const client = getClient();
  const amount = Hbar.fromTinybars(params.amountTinybar.toString());
  const tx = new TransferTransaction()
    .addHbarTransfer(AccountId.fromString(params.fromId), amount.negated())
    .addHbarTransfer(AccountId.fromString(params.toId), amount)
    .setTransactionMemo(params.memo)
    .freezeWith(client);
  const signed = await tx.sign(params.fromKey);
  const response = await signed.execute(client);
  const receipt = await response.getReceipt(client);
  const txId = response.transactionId.toString();
  return { txId, status: receipt.status.toString(), explorerUrl: hashscanTx(txId) };
}

export async function createLedgerTopic(memo = "agenticmarket ledger v1"): Promise<HederaTxResult> {
  const client = getClient();
  const tx = new TopicCreateTransaction().setTopicMemo(memo).setSubmitKey(agentKey().publicKey);
  const response = await tx.execute(client);
  const receipt = await response.getReceipt(client);
  const txId = response.transactionId.toString();
  return {
    txId,
    status: receipt.status.toString(),
    topicId: receipt.topicId?.toString(),
    explorerUrl: hashscanTx(txId),
  };
}

export async function submitHcs(message: unknown, topicId = requireEnv("HCS_TOPIC_ID")): Promise<HederaTxResult> {
  const client = getClient();
  const payload = typeof message === "string" ? message : JSON.stringify(message);
  if (Buffer.byteLength(payload, "utf8") > 1024) {
    throw new Error("HCS message exceeds 1024 bytes");
  }
  const response = await new TopicMessageSubmitTransaction()
    .setTopicId(topicId)
    .setMessage(payload)
    .execute(client);
  const receipt = await response.getReceipt(client);
  const txId = response.transactionId.toString();
  return {
    txId,
    status: receipt.status.toString(),
    sequence: receipt.topicSequenceNumber ? Number(receipt.topicSequenceNumber) : undefined,
    explorerUrl: hashscanTx(txId),
  };
}

export async function createReceiptToken(): Promise<HederaTxResult> {
  const client = getClient();
  const key = agentKey();
  const publicKey: PublicKey = key.publicKey;
  const tx = new TokenCreateTransaction()
    .setTokenName("AgenticMarket Receipt")
    .setTokenSymbol("AMRCPT")
    .setTokenMemo("AgenticMarket proof-of-work receipt")
    .setTokenType(TokenType.NonFungibleUnique)
    .setSupplyType(TokenSupplyType.Finite)
    .setMaxSupply(10_000)
    .setTreasuryAccountId(AccountId.fromString(agentAccountId()))
    .setAdminKey(publicKey)
    .setSupplyKey(publicKey)
    .setFreezeDefault(false)
    .freezeWith(client);
  const signed = await tx.sign(key);
  const response = await signed.execute(client);
  const receipt = await response.getReceipt(client);
  const txId = response.transactionId.toString();
  return {
    txId,
    status: receipt.status.toString(),
    tokenId: receipt.tokenId?.toString(),
    explorerUrl: hashscanTx(txId),
  };
}

export async function mintReceipt(metadata: string, tokenId = requireEnv("HTS_RECEIPT_TOKEN_ID")): Promise<HederaTxResult> {
  if (Buffer.byteLength(metadata, "utf8") > 100) throw new Error("NFT metadata must be <= 100 bytes");
  const client = getClient();
  const key = agentKey();
  const tx = new TokenMintTransaction()
    .setTokenId(tokenId)
    .setMetadata([Buffer.from(metadata, "utf8")])
    .freezeWith(client);
  const signed = await tx.sign(key);
  const response = await signed.execute(client);
  const receipt = await response.getReceipt(client);
  const txId = response.transactionId.toString();
  return {
    txId,
    status: receipt.status.toString(),
    serials: (receipt.serials ?? []).map((s) => Number(s)),
    explorerUrl: hashscanTx(txId),
  };
}

export async function transferReceipt(
  serial: number,
  toAccountId: string,
  tokenId = requireEnv("HTS_RECEIPT_TOKEN_ID"),
): Promise<HederaTxResult> {
  const client = getClient();
  const key = agentKey();
  const tx = new TransferTransaction()
    .addNftTransfer(tokenId, serial, agentAccountId(), toAccountId)
    .freezeWith(client);
  const signed = await tx.sign(key);
  const response = await signed.execute(client);
  const receipt = await response.getReceipt(client);
  const txId = response.transactionId.toString();
  return { txId, status: receipt.status.toString(), explorerUrl: hashscanTx(txId) };
}

/**
 * Associate a customer account with the receipt collection so the treasury can
 * transfer the NFT to it. Already-associated accounts are handled by the caller.
 */
export async function associateReceipt(
  accountId: string,
  privateKey: string,
  tokenId = requireEnv("HTS_RECEIPT_TOKEN_ID"),
): Promise<HederaTxResult> {
  const client = getClient();
  const key = parseHederaPrivateKey(privateKey);
  const tx = new TokenAssociateTransaction()
    .setAccountId(AccountId.fromString(accountId))
    .setTokenIds([tokenId])
    .freezeWith(client);
  const signed = await tx.sign(key);
  const response = await signed.execute(client);
  const receipt = await response.getReceipt(client);
  const txId = response.transactionId.toString();
  return { txId, status: receipt.status.toString(), explorerUrl: hashscanTx(txId) };
}

interface MirrorTransaction {
  transaction_id: string;
  memo?: string;
  memo_base64?: string;
  result?: string;
  consensus_timestamp?: string;
  charged_tx_fee?: number | string;
  transfers?: Array<{ account: string; amount: number | string }>;
}

function decodeMemo(value?: string): string {
  if (!value) return "";
  const decoded = Buffer.from(value, "base64").toString("utf8");
  // Mirror Node normally returns base64. If it returns the plain text instead,
  // keep that form so the comparison does not reject a valid payment.
  return decoded.includes("\uFFFD") || decoded.trim() === "" ? value : decoded;
}

async function mirrorFetch(path: string): Promise<any> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(process.env.HTTP_TIMEOUT_MS ?? 15000));
  try {
    const res = await fetch(`${MIRROR}${path}`, { signal: controller.signal, cache: "no-store" });
    if (!res.ok) throw new Error(`Mirror Node ${res.status}: ${await res.text()}`);
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

export interface PaymentProof {
  txId: string;
  memo: string;
  amountTinybar: number;
  payer?: string;
  consensusTimestamp?: string;
  explorerUrl: string;
}

function matchPayment(transactions: MirrorTransaction[], params: { memo: string; minTinybar: bigint; payTo: string; maxAgeMs?: number }): PaymentProof | undefined {
  const now = Date.now();
  for (const tx of transactions) {
    if (tx.result && tx.result !== "SUCCESS") continue;
    const encodedMemo = tx.memo ?? tx.memo_base64;
    const memo = decodeMemo(encodedMemo);
    if (memo !== params.memo && encodedMemo !== params.memo) continue;
    const payeeTransfers = (tx.transfers ?? []).filter((t) => t.account === params.payTo);
    if (!payeeTransfers.length) continue;
    let receivedTinybar = payeeTransfers.reduce((sum, transfer) => sum + BigInt(transfer.amount), 0n);

    // Mirror Node may aggregate the transaction payer's incoming HBAR and
    // network fee into one net account delta. Restore the fee only when the
    // payee is also the transaction ID's fee payer; the customer debit below
    // must still cover the full quoted amount.
    const feePayer = tx.transaction_id.match(/^(\d+\.\d+\.\d+)[@-]/)?.[1];
    const chargedFee = BigInt(tx.charged_tx_fee ?? 0);
    if (feePayer === params.payTo && receivedTinybar < params.minTinybar) {
      receivedTinybar += chargedFee;
    }
    if (receivedTinybar < params.minTinybar) continue;
    const customerDebit = (tx.transfers ?? []).some(
      (transfer) => transfer.account !== params.payTo && BigInt(transfer.amount) <= -params.minTinybar,
    );
    if (!customerDebit) continue;
    if (params.maxAgeMs && tx.consensus_timestamp) {
      const ts = Number(tx.consensus_timestamp.split(".")[0]) * 1000;
      if (now - ts > params.maxAgeMs) continue;
    }
    const payer = (tx.transfers ?? []).find((transfer) => transfer.account !== params.payTo && BigInt(transfer.amount) < 0n)?.account;
    return {
      txId: tx.transaction_id,
      memo,
      amountTinybar: Number(receivedTinybar),
      payer,
      consensusTimestamp: tx.consensus_timestamp,
      explorerUrl: hashscanTx(tx.transaction_id),
    };
  }
  return undefined;
}

/**
 * Verify a Hedera payment on the Mirror Node. Newly submitted transactions can
 * take a few seconds to appear, so poll instead of failing the paid job.
 */
export async function verifyPayment(params: {
  memo: string;
  minTinybar: bigint;
  payTo?: string;
  txId?: string;
  maxAgeMs?: number;
  timeoutMs?: number;
  pollMs?: number;
}): Promise<PaymentProof> {
  const payTo = params.payTo ?? agentAccountId();
  // Mirror Node filters transaction collections by account/timestamp, not by
  // `transaction.id`. Its supported single-transaction endpoint takes the ID
  // as a path segment. SDK IDs use `account@seconds.nanos`; Mirror Node uses
  // `account-seconds-nanos`.
  const txId = params.txId?.trim();
  const mirrorTxId = txId?.replace(/^(\d+\.\d+\.\d+)@(\d+)\.(\d+)$/, "$1-$2-$3");
  const query = mirrorTxId
    ? `/transactions/${encodeURIComponent(mirrorTxId)}`
    : `/transactions?account.id=${encodeURIComponent(payTo)}&transactiontype=cryptotransfer&limit=100&order=desc`;
  const deadline = Date.now() + (params.timeoutMs ?? 30_000);
  const pollMs = params.pollMs ?? 1500;
  let lastError: unknown;

  do {
    try {
      const data = await mirrorFetch(query);
      const transactions = Array.isArray(data.transactions)
        ? data.transactions
        : data.transaction_id
          ? [data]
          : [];
      const match = matchPayment(transactions, { memo: params.memo, minTinybar: params.minTinybar, payTo, maxAgeMs: params.maxAgeMs });
      if (match) return match;
      lastError = new Error(`No matching HBAR payment for memo ${params.memo}`);
    } catch (err) {
      lastError = err;
    }
    if (Date.now() + pollMs > deadline) break;
    await new Promise((r) => setTimeout(r, pollMs));
  } while (Date.now() < deadline);

  throw new Error(
    `Payment not confirmed: ${lastError instanceof Error ? lastError.message : String(lastError)}. The transfer may still be pending; check HashScan and retry.`,
  );
}

export async function transactionFeeTinybar(txId: string): Promise<bigint | undefined> {
  const mirrorTxId = txId.trim().replace(/^(\d+\.\d+\.\d+)@(\d+)\.(\d+)$/, "$1-$2-$3");
  const data = await mirrorFetch(`/transactions/${encodeURIComponent(mirrorTxId)}`);
  const tx = Array.isArray(data.transactions) ? data.transactions[0] : data;
  if (!tx?.charged_tx_fee) return undefined;
  return BigInt(tx.charged_tx_fee);
}

export async function getHcsMessages(topicId = requireEnv("HCS_TOPIC_ID"), limit = 100): Promise<
  Array<{ sequence: number; consensusTimestamp: string; message: unknown; raw: string; explorerUrl: string }>
> {
  const data = await mirrorFetch(`/topics/${topicId}/messages?limit=${limit}&order=desc`);
  return (data.messages ?? []).map((m: any) => {
    const raw = Buffer.from(m.message, "base64").toString("utf8");
    let message: unknown = raw;
    try {
      message = JSON.parse(raw);
    } catch {
      // keep raw text
    }
    return {
      sequence: Number(m.sequence_number),
      consensusTimestamp: m.consensus_timestamp,
      message,
      raw,
      explorerUrl: `${HASHSCAN}/topic/${topicId}?sequence=${m.sequence_number}`,
    };
  });
}

export async function getTopicInfo(topicId = requireEnv("HCS_TOPIC_ID")): Promise<any> {
  return mirrorFetch(`/topics/${topicId}`);
}

export async function getTokenInfo(tokenId: string): Promise<any> {
  return mirrorFetch(`/tokens/${tokenId}`);
}

export async function getAccountInfo(accountId: string): Promise<any> {
  return mirrorFetch(`/accounts/${accountId}`);
}

export async function getAccountTransactions(accountId: string, limit = 100): Promise<any[]> {
  const data = await mirrorFetch(`/transactions?account.id=${encodeURIComponent(accountId)}&limit=${Math.min(100, Math.max(1, limit))}&order=desc`);
  return Array.isArray(data.transactions) ? data.transactions : [];
}

export async function getAccountTokens(accountId: string, limit = 100): Promise<any[]> {
  const data = await mirrorFetch(`/accounts/${encodeURIComponent(accountId)}/tokens?limit=${Math.min(100, Math.max(1, limit))}&order=desc`);
  return Array.isArray(data.tokens) ? data.tokens : [];
}

export async function getTokenTransfers(tokenId: string, limit = 100): Promise<any[]> {
  const data = await mirrorFetch(`/tokens/${encodeURIComponent(tokenId)}/transfers?limit=${Math.min(100, Math.max(1, limit))}&order=desc`);
  return Array.isArray(data.transfers) ? data.transfers : [];
}
