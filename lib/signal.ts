import { getMarketSnapshot } from "./market";
import { sha256Hex } from "./store";

export interface SignalDraft {
  pair: string;
  signal: "long" | "short" | "neutral";
  confidence: number;
  price: number;
  change24h: number;
  contentHash: string;
  source: string;
  rationale: string;
  raw: Record<string, unknown>;
}

export async function generateSignal(pair: string): Promise<SignalDraft> {
  const market = await getMarketSnapshot(pair);
  const momentum = market.change24h;
  const abs = Math.abs(momentum);
  let signal: "long" | "short" | "neutral" = "neutral";
  if (momentum > 1.5) signal = "long";
  if (momentum < -1.5) signal = "short";
  const confidence = Math.max(0.05, Math.min(0.95, 0.5 + abs / 40));
  const rationale =
    signal === "neutral"
      ? `24h change ${momentum.toFixed(2)}% is inside the neutral band; wait for a break.`
      : `${signal.toUpperCase()} momentum: 24h change ${momentum.toFixed(2)}%, source ${market.source}.`;
  const contentHash = sha256Hex(
    JSON.stringify({ pair: market.pair, signal, confidence, price: market.price, change24h: momentum, source: market.source }),
  );
  return {
    pair: market.pair,
    signal,
    confidence: Number(confidence.toFixed(3)),
    price: market.price,
    change24h: momentum,
    contentHash,
    source: market.source,
    rationale,
    raw: market as unknown as Record<string, unknown>,
  };
}
