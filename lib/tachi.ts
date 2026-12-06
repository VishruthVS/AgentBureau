import {
  TachiClient,
  buildCallTx,
  buildDeployTx,
  evmAddressFromPubKey,
  evmTxHash,
  maxGasFeeSats,
  signEVMTx,
} from "@tachibtc/tachi-sdk-ts";
import {
  broadcastTachiTx,
  buildTachiTxDeposit,
  signTachiTx,
  vtxoIdFromDeposit,
  waitForVtxoCommit,
} from "@tachibtc/taurus-vault-core";
import { schnorr } from "@noble/curves/secp256k1.js";
import { bech32m } from "@scure/base";
import { decodeAbiParameters, decodeFunctionResult, encodeDeployData, encodeFunctionData, type Abi } from "viem";
import { getArtifact, getAddress, type ContractName } from "./contracts";
import { requireEnv } from "./env";

export const TACHI_EXPLORER = "https://signet.tachibtcscan.com";
export const TACHI_RPC = process.env.TACHI_RPC_URL ?? "https://rpc-signet.tachibtc.com";

/**
 * Convert the Tachi x-only pubkey into the Taproot address the faucet expects.
 *
 * Tachi treats the witness program as the raw x-only key (it does not apply the
 * BIP341 key-path tweak), so this is bech32m(hrp, [1, ...words(pubkey)]).
 * Sending to a BIP86-tweaked address would credit a different key that this
 * signer cannot spend.
 */
export function tachiTaprootAddress(pubKey: string): string {
  const hex = pubKey.trim().replace(/^0x/i, "");
  if (!/^[0-9a-f]{64}$/i.test(hex)) {
    throw new Error(`Tachi pubkey must be 32 bytes of hex; got ${pubKey.length} chars`);
  }
  const program = Uint8Array.from(Buffer.from(hex, "hex"));
  return bech32m.encode("tb", [1, ...bech32m.toWords(program)]);
}

export interface TachiContext {
  client: TachiClient;
  privateKey: Uint8Array;
  pubKey: string;
  address: `0x${string}`;
  signer: (sigHash: Uint8Array) => Uint8Array;
}

let cached: TachiContext | undefined;
let cachedClient: TachiContext | undefined;

function contextFromPrivateKey(privateKeyHex: string, pubKeyOverride?: string, expectedAddress?: string): TachiContext {
  const privateKey = Uint8Array.from(Buffer.from(privateKeyHex.replace(/^0x/, ""), "hex"));
  if (privateKey.length !== 32) throw new Error("TACHI private key must be 32 bytes of hex");
  const derived = Buffer.from(schnorr.getPublicKey(privateKey)).toString("hex");
  // A Tachi pubkey is 32-byte x-only hex. Only trust an override that looks
  // like one (some SDK helpers accept a compressed key, but the Tachi wire
  // format wants x-only).
  const override = (pubKeyOverride ?? "").replace(/^0x/, "");
  const pubKey = override.length === 64 ? override : derived;
  const signer = (sigHash: Uint8Array) => schnorr.sign(sigHash, privateKey);
  const address = evmAddressFromPubKey(pubKey) as `0x${string}`;
  if (expectedAddress && expectedAddress.toLowerCase() !== address.toLowerCase()) {
    throw new Error(
      `TACHI key does not match TACHI_CLIENT_ADDRESS (derived ${address}, expected ${expectedAddress})`,
    );
  }
  const client = new TachiClient({ baseUrl: TACHI_RPC, timeoutMs: 45_000 });
  return { client, privateKey, pubKey, address, signer };
}

export function getTachi(): TachiContext {
  if (cached) return cached;
  cached = contextFromPrivateKey(requireEnv("TACHI_PRIVATE_KEY"), process.env.TACHI_PUBKEY);
  return cached;
}

/**
 * The customer/demo side of the cross-chain flows. Falls back to the agent key
 * when no separate client key is configured, which still works on Signet but
 * means the same on-chain actor plays both sides.
 */
export function getTachiClient(): TachiContext {
  if (cachedClient) return cachedClient;
  if (!process.env.TACHI_CLIENT_PRIVATE_KEY) {
    cachedClient = getTachi();
    return cachedClient;
  }
  cachedClient = contextFromPrivateKey(process.env.TACHI_CLIENT_PRIVATE_KEY, undefined, process.env.TACHI_CLIENT_ADDRESS);
  return cachedClient;
}

export function explorerTx(hash: string): string {
  return `${TACHI_EXPLORER}/tx/${hash}`;
}

export function explorerAddress(address: string): string {
  return `${TACHI_EXPLORER}/address/${address}`;
}

/** Tachi charges one milli-sat per gas unit (gas price = 1). */
export function tachiGasFeeSats(gasUsed: number): string {
  return String(Math.ceil(Math.max(0, gasUsed) / 1000));
}

export function decodeRevert(data?: string): string {
  if (!data || data === "0x") return "execution reverted";
  if (data.startsWith("0x08c379a0")) {
    try {
      const [reason] = decodeAbiParameters([{ type: "string" }], `0x${data.slice(10)}`);
      return String(reason);
    } catch {
      return data;
    }
  }
  return data;
}

async function spendable(ctx: TachiContext) {
  const { vtxos } = await ctx.client.getAddressVtxos(ctx.pubKey);
  const coins = vtxos.filter((v) => !v.spent && !v.locked);
  const total = coins.reduce((sum, v) => sum + BigInt(v.amount), 0n);
  return { ids: coins.map((v) => v.id), total };
}

function changeOutput(ctx: TachiContext, total: bigint, gasLimit: bigint) {
  const maxFee = maxGasFeeSats({ gasLimit, gasPrice: 1n });
  if (total < maxFee) {
    throw new Error(`Insufficient Tachi sats: need ${maxFee}, have ${total}. Fund the key from the Signet faucet.`);
  }
  const change = total - maxFee;
  return {
    maxFee,
    outputs: change > 0n ? [{ owner: ctx.pubKey, amount: change }] : undefined,
  };
}

async function waitForReceipt(ctx: TachiContext, hash: string) {
  let lastError: unknown;
  for (let i = 0; i < 90; i++) {
    try {
      return await ctx.client.getEvmReceipt(hash);
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error(`No Tachi receipt for ${hash}: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

export async function simulateContract(
  name: ContractName,
  functionName: string,
  args: unknown[] = [],
  from = getTachi().address,
): Promise<{ ok: boolean; reason: string; gasUsed: number; returnData?: string }> {
  const ctx = getTachi();
  const artifact = getArtifact(name);
  const data = encodeFunctionData({ abi: artifact.abi as Abi, functionName, args });
  const result = await ctx.client.evmCall({ from, to: getAddress(name), data });
  return {
    ok: result.status === 1,
    reason: result.status === 1 ? "ok" : decodeRevert(result.return_data),
    gasUsed: result.gas_used,
    returnData: result.return_data,
  };
}

export async function readContract<T = unknown>(
  name: ContractName,
  functionName: string,
  args: unknown[] = [],
): Promise<T> {
  const ctx = getTachi();
  const artifact = getArtifact(name);
  const data = encodeFunctionData({ abi: artifact.abi as Abi, functionName, args });
  const result = await ctx.client.evmCall({ from: ctx.address, to: getAddress(name), data });
  if (result.status !== 1) throw new Error(`Tachi read failed: ${decodeRevert(result.return_data)}`);
  return decodeFunctionResult({
    abi: artifact.abi as Abi,
    functionName,
    data: (result.return_data ?? "0x") as `0x${string}`,
  }) as T;
}

export interface TachiWriteResult {
  txHash: string;
  explorerUrl: string;
  receipt: { status: number; gas_used: number; contract_address?: string; logs: unknown[]; error?: string };
}

export async function writeContractAs(
  ctx: TachiContext,
  name: ContractName,
  functionName: string,
  args: unknown[] = [],
): Promise<TachiWriteResult> {
  const artifact = getArtifact(name);
  const to = getAddress(name);
  const data = encodeFunctionData({ abi: artifact.abi as Abi, functionName, args });
  const simulation = await ctx.client.evmCall({ from: ctx.address, to, data });
  if (simulation.status !== 1) throw new Error(`Simulation failed: ${decodeRevert(simulation.return_data)}`);

  const gasLimit = BigInt(Math.min(1_000_000, Math.max(21_000, Math.ceil(simulation.gas_used * 1.25))));
  const coins = await spendable(ctx);
  const { outputs } = changeOutput(ctx, coins.total, gasLimit);
  const nonce = await ctx.client.getEvmNonce(ctx.pubKey);
  const unsigned = buildCallTx({
    inputs: coins.ids,
    outputs,
    pubKey: ctx.pubKey,
    nonce,
    gasLimit,
    gasPrice: 1n,
    to,
    data,
  });
  const signed = await signEVMTx(unsigned, ctx.signer);
  const sent = (await ctx.client.sendEvmTx(signed)) as { result?: { code?: number; log?: string } };
  if (sent.result?.code !== 0) throw new Error(`Tachi broadcast rejected: ${sent.result?.log ?? "unknown"}`);
  const hash = await evmTxHash(signed);
  const receipt = await waitForReceipt(ctx, hash);
  if (receipt.status !== 1) throw new Error(`Tachi tx reverted: ${decodeRevert(receipt.return_data)}`);
  return { txHash: hash, explorerUrl: explorerTx(hash), receipt };
}

export async function writeContract(
  name: ContractName,
  functionName: string,
  args: unknown[] = [],
): Promise<TachiWriteResult> {
  return writeContractAs(getTachi(), name, functionName, args);
}

export async function writeContractWithClient(
  name: ContractName,
  functionName: string,
  args: unknown[] = [],
): Promise<TachiWriteResult> {
  return writeContractAs(getTachiClient(), name, functionName, args);
}

export async function deployContract(name: ContractName, args: unknown[] = []): Promise<TachiWriteResult> {
  const ctx = getTachi();
  const artifact = getArtifact(name);
  const initCode = encodeDeployData({
    abi: artifact.abi as Abi,
    bytecode: artifact.bytecode,
    args,
  });
  // Explicitly provide the protocol maximum during constructor simulation.
  // Some constructors (SpendVault in particular) approach the RPC default
  // gas cap; leaving this implicit can make the simulator return init code as
  // return_data when it exhausts its default budget.
  const simulation = await ctx.client.evmCall({ from: ctx.address, data: initCode, gas: 1_000_000 });
  if (simulation.status !== 1) {
    const detail = simulation.error || decodeRevert(simulation.return_data);
    throw new Error(`Deploy simulation failed for ${name}: ${detail}`);
  }
  const gasLimit = BigInt(Math.min(1_000_000, Math.max(100_000, Math.ceil(simulation.gas_used * 1.25))));
  const coins = await spendable(ctx);
  const { outputs } = changeOutput(ctx, coins.total, gasLimit);
  const nonce = await ctx.client.getEvmNonce(ctx.pubKey);
  const unsigned = buildDeployTx({
    inputs: coins.ids,
    outputs,
    pubKey: ctx.pubKey,
    nonce,
    gasLimit,
    gasPrice: 1n,
    initCode,
  });
  const signed = await signEVMTx(unsigned, ctx.signer);
  const sent = (await ctx.client.sendEvmTx(signed)) as { result?: { code?: number; log?: string } };
  if (sent.result?.code !== 0) throw new Error(`Tachi deploy rejected: ${sent.result?.log ?? "unknown"}`);
  const hash = await evmTxHash(signed);
  const receipt = await waitForReceipt(ctx, hash);
  if (receipt.status !== 1) throw new Error(`Tachi deploy reverted: ${decodeRevert(receipt.return_data)}`);
  return { txHash: hash, explorerUrl: explorerTx(hash), receipt };
}

export const TACHI_MEMPOOL = "https://mempool.space/signet/api";

export interface TachiDepositClaim {
  txid: string;
  vout: number;
  amountSats: string;
  commitTxHash: string;
  vtxoId: string;
}

interface L1Output {
  txid: string;
  vout: number;
  value: number;
  confirmed: boolean;
}

interface DepositStatus {
  txid: string;
  vout: number;
  status: string;
  claimed: boolean;
  confirmations?: number;
  amount_sat?: number;
}

/** List L1 outputs paying the Tachi key's Taproot address (faucet claims live here). */
async function l1Outputs(address: string): Promise<L1Output[]> {
  const res = await fetch(`${TACHI_MEMPOOL}/address/${address}/txs`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new Error(`mempool.space returned HTTP ${res.status} for ${address}`);
  const txs = (await res.json()) as Array<{
    txid: string;
    status?: { confirmed?: boolean };
    vout?: Array<{ value?: number; scriptpubkey_address?: string }>;
  }>;
  const outputs: L1Output[] = [];
  for (const tx of txs) {
    for (const [vout, out] of (tx.vout ?? []).entries()) {
      if (out.scriptpubkey_address !== address || !out.value) continue;
      outputs.push({ txid: tx.txid, vout, value: out.value, confirmed: Boolean(tx.status?.confirmed) });
    }
  }
  return outputs;
}

async function depositFeeSats(): Promise<bigint> {
  try {
    const res = await fetch(`${TACHI_RPC}/tachi_feeEstimate?type=deposit`, {
      headers: { accept: "application/json" },
    });
    if (!res.ok) return 1n;
    const body = (await res.json()) as { recommended_fee_sat?: number; min_fee_sat?: number };
    // Signet's current relay policy rejects 1 sat as below-minimum for a
    // deposit envelope despite reporting min_fee_sat=1. Use a 2 sat floor.
    return BigInt(Math.max(2, body.recommended_fee_sat ?? body.min_fee_sat ?? 2));
  } catch {
    return 2n;
  }
}

async function depositStatus(txid: string, vout: number): Promise<DepositStatus | undefined> {  const res = await fetch(`${TACHI_RPC}/tachi_depositStatus?txid=${txid}&vout=${vout}`, {
    headers: { accept: "application/json" },
  });
  const body = await res.text();
  if (!res.ok) return undefined;
  try {
    return JSON.parse(body) as DepositStatus;
  } catch {
    return undefined;
  }
}

/**
 * Claim faucet (L1) funds into spendable VTXOs.
 *
 * Sending sats to the Tachi Taproot address only creates a Bitcoin output. The
 * Tachi ledger credits it when a signed TxDeposit for the outpoint is
 * broadcast — until then `tachiSats()` reads 0 even though the faucet tx is
 * confirmed. Deposits spend no inputs and are NOT idempotent, so this checks
 * `tachi_depositStatus` first and only claims outpoints still `claimable`.
 */
export async function claimTachiDeposits(context = getTachi()): Promise<TachiDepositClaim[]> {
  const address = tachiTaprootAddress(context.pubKey);
  const outputs = await l1Outputs(address);
  const claims: TachiDepositClaim[] = [];
  const signer = {
    publicKey: Buffer.from(context.pubKey, "hex"),
    sign: (hash: Uint8Array) => context.signer(hash),
    signSchnorr: (hash: Uint8Array) => context.signer(hash),
  };

  for (const out of outputs) {
    if (!out.confirmed) continue;
    const status = await depositStatus(out.txid, out.vout);
    if (!status || status.claimed || status.status !== "claimable") continue;

    const amount = BigInt(status.amount_sat ?? out.value);
    // TxDeposit still needs a protocol fee or the daemon rejects it with
    // "fee below minimum"; `/tachi_feeEstimate?type=deposit` is the source.
    const feeSats = await depositFeeSats();
    const unsigned = buildTachiTxDeposit({ userXOnly: signer.publicKey, amountSats: amount, nonce: 0n, feeSats });
    const signed = await signTachiTx(unsigned, signer);
    const vtxoId = vtxoIdFromDeposit(signed);
    const broadcast = await broadcastTachiTx(signed, {
      url: `${TACHI_RPC}/tachi_txBroadcastSync`,
      timeoutMs: 30_000,
    });
    await waitForVtxoCommit(vtxoId, { baseUrl: TACHI_RPC, overallTimeoutMs: 120_000 });
    claims.push({
      txid: out.txid,
      vout: out.vout,
      amountSats: amount.toString(),
      commitTxHash: broadcast.tendermintTxHash,
      vtxoId: vtxoId.toString("hex"),
    });
  }

  return claims;
}

export async function tachiSats(): Promise<string> {
  const ctx = getTachi();
  const coins = await spendable(ctx);
  return coins.total.toString();
}

export function tachiAddress(): `0x${string}` {
  return getTachi().address;
}

export function tachiPubKey(): string {
  return getTachi().pubKey;
}
