export interface MarketSnapshot {
  pair: string;
  base: string;
  quote: string;
  price: number;
  change24h: number;
  high24h?: number;
  low24h?: number;
  volume24h?: number;
  marketCap?: number;
  source: string;
  fetchedAt: string;
}

const COINGECKO_IDS: Record<string, string> = {
  HBAR: "hedera-hashgraph",
  BTC: "bitcoin",
  ETH: "ethereum",
  SOL: "solana",
  XRP: "ripple",
  DOGE: "dogecoin",
  ADA: "cardano",
  AVAX: "avalanche-2",
  LINK: "chainlink",
  USDC: "usd-coin",
};

async function fetchJson(url: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(process.env.HTTP_TIMEOUT_MS ?? 15000));
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { accept: "application/json" }, cache: "no-store" });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

function normalizePair(pair: string): { base: string; quote: string } {
  const clean = pair.toUpperCase().replace("/", "-");
  const [base, quote = "USD"] = clean.split("-");
  return { base, quote };
}

async function fromCoinGecko(pair: string): Promise<MarketSnapshot> {
  const { base, quote } = normalizePair(pair);
  const id = COINGECKO_IDS[base] ?? base.toLowerCase();
  const vs = quote.toLowerCase();
  const url = `${process.env.COINGECKO_BASE_URL ?? "https://api.coingecko.com/api/v3"}/simple/price?ids=${encodeURIComponent(id)}&vs_currencies=${encodeURIComponent(vs)}&include_24hr_change=true&include_market_cap=true&include_24hr_vol=true`;
  const data = await fetchJson(url);
  const row = data[id];
  if (!row) throw new Error(`CoinGecko has no data for ${id}`);
  return {
    pair: `${base}-${quote}`,
    base,
    quote,
    price: Number(row[vs]),
    change24h: Number(row[`${vs}_24h_change`] ?? 0),
    volume24h: Number(row[`${vs}_24h_vol`] ?? 0),
    marketCap: Number(row[`${vs}_market_cap`] ?? 0),
    source: "coingecko",
    fetchedAt: new Date().toISOString(),
  };
}

async function fromBinance(pair: string): Promise<MarketSnapshot> {
  const { base, quote } = normalizePair(pair);
  const symbol = `${base}${quote === "USD" ? "USDT" : quote}`;
  const url = `${process.env.BINANCE_BASE_URL ?? "https://api.binance.com"}/api/v3/ticker/24hr?symbol=${encodeURIComponent(symbol)}`;
  const data = await fetchJson(url);
  return {
    pair: `${base}-${quote}`,
    base,
    quote,
    price: Number(data.lastPrice),
    change24h: Number(data.priceChangePercent),
    high24h: Number(data.highPrice),
    low24h: Number(data.lowPrice),
    volume24h: Number(data.quoteVolume),
    source: "binance",
    fetchedAt: new Date().toISOString(),
  };
}

export async function getMarketSnapshot(pair: string): Promise<MarketSnapshot> {
  try {
    return await fromCoinGecko(pair);
  } catch (first) {
    try {
      return await fromBinance(pair);
    } catch (second) {
      throw new Error(
        `Market data failed. CoinGecko: ${first instanceof Error ? first.message : String(first)}; Binance: ${
          second instanceof Error ? second.message : String(second)
        }`,
      );
    }
  }
}
