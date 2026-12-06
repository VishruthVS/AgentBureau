import { identityFromEnv } from "./uaid";
import { submitHcs } from "./hedera";
import { publicConfig } from "./env";

export function buildAgentCard() {
  const identity = identityFromEnv();
  const cfg = publicConfig();
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")).replace(/\/$/, "");
  return {
    name: cfg.agent.name,
    description:
      "Hedera-native account and HTS token due-diligence reports based on Mirror Node account, transaction, and token evidence.",
    version: cfg.agent.version,
    did: identity.uaid,
    protocol: cfg.agent.protocol,
    endpoints: {
      a2a: `${base}/api/a2a`,
      reports: `${base}/api/agentbureau`,
      agentJson: `${base}/.well-known/agent.json`,
    },
    skills: cfg.agent.skills.map((id) => ({ id })),
    capabilities: {
      streaming: false,
      pushNotifications: false,
      x402: {
        scheme: "hedera-exact",
        network: "hedera:testnet",
        payTo: cfg.hedera.accountId,
      },
    },
  };
}

export async function publishIdentity() {
  const identity = identityFromEnv();
  const cfg = publicConfig();
  const profile = {
    p: "hcs-11",
    op: "register",
    version: "1.0",
    type: 1,
    display_name: cfg.agent.name,
    uaid: identity.uaid,
    inboundTopicId: cfg.hedera.topicId,
    outboundTopicId: cfg.hedera.topicId,
    capabilities: {
      protocol: cfg.agent.protocol,
      x402: "hedera:testnet",
      ideas: ["agentbureau"],
    },
    m: "AgentBureau identity profile",
  };
  const skills = {
    p: "hcs-26",
    op: "register",
    t_id: cfg.hedera.topicId,
    account_id: cfg.hedera.accountId,
    metadata: {
      name: cfg.agent.name,
      description: "Evidence-backed due-diligence reports with HBAR payments and Tachi proof anchoring.",
      author: "AgentBureau",
      license: "MIT",
      tags: cfg.agent.skills,
      homepage: (process.env.NEXT_PUBLIC_APP_URL ?? (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")).replace(/\/$/, ""),
      repo: "local",
    },
    m: "AgentBureau skills registration",
  };
  const profileTx = await submitHcs(profile);
  const skillsTx = await submitHcs(skills);
  return { identity, profileTx, skillsTx, agentCard: buildAgentCard() };
}
