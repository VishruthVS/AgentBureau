import crypto from "node:crypto";
import bs58 from "bs58";

export interface AgentIdentityInput {
  registry: string;
  name: string;
  version: string;
  protocol: string;
  nativeId: string;
  skills: number[];
  uid?: string;
  domain?: string;
}

export interface AgentIdentity {
  uaid: string;
  canonical: string;
  hashHex: string;
  data: AgentIdentityInput;
}

export function canonicalAgentData(input: AgentIdentityInput) {
  return {
    registry: input.registry.toLowerCase().trim(),
    name: input.name.trim(),
    version: input.version.trim(),
    protocol: input.protocol.toLowerCase().trim(),
    nativeId: input.nativeId.trim(),
    skills: [...input.skills].map(Number).sort((a, b) => a - b),
  };
}

export function generateUaid(input: AgentIdentityInput): AgentIdentity {
  const data = canonicalAgentData(input);
  const canonical = JSON.stringify(data, Object.keys(data).sort());
  const hash = crypto.createHash("sha384").update(canonical, "utf8").digest();
  const encoded = bs58.encode(hash);
  const params = [
    `uid=${input.uid ?? "0"}`,
    `registry=${data.registry}`,
    `proto=${data.protocol}`,
    `nativeId=${data.nativeId}`,
    ...(input.domain ? [`domain=${input.domain}`] : []),
  ];
  return {
    uaid: `uaid:aid:${encoded};${params.join(";")}`,
    canonical,
    hashHex: hash.toString("hex"),
    data,
  };
}

export function identityFromEnv(): AgentIdentity {
  const account = process.env.HEDERA_ACCOUNT_ID ?? "0.0.0";
  const network = process.env.HEDERA_NETWORK ?? "testnet";
  return generateUaid({
    registry: "hedera",
    name: process.env.AGENT_NAME ?? "AgentBureau",
    version: process.env.AGENT_VERSION ?? "1.0.0",
    protocol: process.env.AGENT_PROTOCOL ?? "a2a",
    nativeId: `hedera:${network}:${account}`,
    skills: (process.env.AGENT_SKILLS ?? "9,10,11,13,16,39")
      .split(",")
      .map((s) => Number(s.trim()))
      .filter(Number.isFinite),
    uid: account,
    domain: process.env.AGENT_DOMAIN ?? process.env.VERCEL_URL ?? "localhost",
  });
}
