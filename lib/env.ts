export type EnvStage = "hedera-setup" | "tachi-deploy" | "demo";

const HEDERA_REQUIRED = ["HEDERA_NETWORK", "HEDERA_ACCOUNT_ID", "HEDERA_PRIVATE_KEY"] as const;
const HEDERA_ENTITIES = ["HCS_TOPIC_ID", "HTS_RECEIPT_TOKEN_ID"] as const;
const DEMO_CUSTOMER = ["DEMO_CUSTOMER_ACCOUNT_ID", "DEMO_CUSTOMER_PRIVATE_KEY"] as const;
const TACHI_REQUIRED = ["TACHI_PRIVATE_KEY"] as const;
const TACHI_ADDRESSES = ["TACHI_RECEIPT_ANCHOR_ADDRESS"] as const;

export function has(name: string): boolean {
  return Boolean(process.env[name] && process.env[name]!.trim().length > 0);
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error(`Missing environment variable: ${name}`);
  return value.trim();
}

export function missingFor(stage: EnvStage): string[] {
  const groups: string[] =
    stage === "hedera-setup"
      ? [...HEDERA_REQUIRED]
      : stage === "tachi-deploy"
        ? [...TACHI_REQUIRED]
        : [...HEDERA_REQUIRED, ...HEDERA_ENTITIES, ...TACHI_REQUIRED, ...TACHI_ADDRESSES];
  const missing = groups.filter((name) => !has(name));
  if (stage === "demo" && process.env.VERCEL) {
    for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]) {
      if (!has(name) && !missing.includes(name)) missing.push(name);
    }
  }
  return missing;
}


/** Requirements for the Hedera-first paid report flow with its Tachi proof anchor. */
export function missingForAgentBureau(): string[] {
  const missing: string[] = [...HEDERA_REQUIRED, ...HEDERA_ENTITIES, ...TACHI_REQUIRED, ...TACHI_ADDRESSES].filter((name) => !has(name));
  if (process.env.VERCEL) {
    for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]) {
      if (!has(name) && !missing.includes(name)) missing.push(name);
    }
  }
  return missing;
}

/** Optional signer used only by the one-click customer payment helper. */
export function missingDemoCustomer(): string[] {
  return DEMO_CUSTOMER.filter((name) => !has(name));
}

export function optionalMissing(): string[] {
  return [
    "DATA_PROVIDER_ACCOUNT_ID",
    "SUBCONTRACTOR_ACCOUNT_ID",
    "TACHI_SUBCONTRACTOR_ADDRESS",
    "OPENAI_API_KEY",
  ].filter((name) => !has(name));
}

export function assertTestnet(): void {
  if ((process.env.HEDERA_NETWORK ?? "testnet") !== "testnet") {
    throw new Error("AgentBureau is testnet-only. Set HEDERA_NETWORK=testnet.");
  }
}

export function publicConfig() {
  return {
    appName: "AgentBureau",
    network: process.env.HEDERA_NETWORK ?? "testnet",
    agent: {
      name: process.env.AGENT_NAME ?? "AgentBureau",
      version: process.env.AGENT_VERSION ?? "1.0.0",
      protocol: process.env.AGENT_PROTOCOL ?? "a2a",
      domain: process.env.AGENT_DOMAIN ?? process.env.VERCEL_URL ?? "localhost",
      skills: (process.env.AGENT_SKILLS ?? "9,10,11,13,16,39")
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n)),
    },
    hedera: {
      accountId: process.env.HEDERA_ACCOUNT_ID ?? "",
      topicId: process.env.HCS_TOPIC_ID ?? "",
      receiptTokenId: process.env.HTS_RECEIPT_TOKEN_ID ?? "",
      subscriptionTokenId: process.env.HTS_SUBSCRIPTION_TOKEN_ID ?? "",
      mirrorNode: "https://testnet.mirrornode.hedera.com/api/v1",
      explorer: "https://hashscan.io/testnet",
    },
    tachi: {
      rpc: process.env.TACHI_RPC_URL ?? "https://rpc-signet.tachibtc.com",
      explorer: "https://signet.tachibtcscan.com",
      token: process.env.TACHI_TOKEN_ADDRESS ?? "",
      registry: process.env.TACHI_REGISTRY_ADDRESS ?? "",
      escrow: process.env.TACHI_ESCROW_ADDRESS ?? "",
      spendVault: process.env.TACHI_SPEND_VAULT_ADDRESS ?? "",
      receiptAnchor: process.env.TACHI_RECEIPT_ANCHOR_ADDRESS ?? "",
      riskVault: process.env.TACHI_RISK_VAULT_ADDRESS ?? "",
    },
    prices: {
      agentBureauTinybar: process.env.PRICE_AGENTBUREAU_TINYBAR ?? "1500000000",
      agentShieldTinybar: process.env.PRICE_AGENTSHIELD_TINYBAR ?? "50000000",
      signalTinybar: process.env.PRICE_SIGNAL_TINYBAR ?? "100000000",
      subscriptionTinybar: process.env.SUB_PRICE_TINYBAR ?? "1000000000",
    },
  };
}

export function hbarToTinybar(hbar: number | string): bigint {
  const value = typeof hbar === "string" ? Number(hbar) : hbar;
  if (!Number.isFinite(value) || value < 0) throw new Error("Invalid HBAR amount");
  return BigInt(Math.round(value * 100_000_000));
}

export function tinybarToHbar(tinybar: bigint | number | string): string {
  const value = typeof tinybar === "bigint" ? tinybar : BigInt(tinybar);
  const whole = value / 100_000_000n;
  const fraction = value % 100_000_000n;
  return `${whole}.${fraction.toString().padStart(8, "0")}`;
}
