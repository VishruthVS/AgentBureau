import fs from "node:fs";
import path from "node:path";
import type { Abi } from "viem";

export type ContractName =
  | "MockToken"
  | "AgentRegistry"
  | "JobEscrow"
  | "SpendVault"
  | "ReceiptAnchor"
  | "RiskVault";

export interface Artifact {
  abi: Abi;
  bytecode: `0x${string}`;
}

const ARTIFACTS_PATH = path.join(process.cwd(), "lib", "tachi-artifacts.json");
const DEPLOYMENTS_PATH = path.join(process.cwd(), "lib", "tachi-deployments.json");

let cache: Record<string, Artifact> | undefined;

export function loadArtifacts(): Record<string, Artifact> {
  if (cache) return cache;
  if (!fs.existsSync(ARTIFACTS_PATH)) {
    throw new Error("Missing deployments/artifacts.json. Run: npm run deploy:tachi");
  }
  cache = JSON.parse(fs.readFileSync(ARTIFACTS_PATH, "utf8")) as Record<string, Artifact>;
  return cache;
}

export function getArtifact(name: ContractName): Artifact {
  const artifacts = loadArtifacts();
  const artifact = artifacts[name];
  if (!artifact) throw new Error(`Missing artifact for ${name}. Run: npm run deploy:tachi`);
  return artifact;
}

export interface DeploymentRecord {
  chainId: string;
  deployedAt: string;
  deployer: string;
  contracts: Record<string, { address: string; txHash: string; explorerUrl: string }>;
}

export function loadDeployments(): DeploymentRecord {
  if (!fs.existsSync(DEPLOYMENTS_PATH)) {
    throw new Error("Missing deployments/signet.json. Run: npm run deploy:tachi");
  }
  return JSON.parse(fs.readFileSync(DEPLOYMENTS_PATH, "utf8")) as DeploymentRecord;
}

const ENV_ADDRESS: Record<ContractName, string> = {
  MockToken: "TACHI_TOKEN_ADDRESS",
  AgentRegistry: "TACHI_REGISTRY_ADDRESS",
  JobEscrow: "TACHI_ESCROW_ADDRESS",
  SpendVault: "TACHI_SPEND_VAULT_ADDRESS",
  ReceiptAnchor: "TACHI_RECEIPT_ANCHOR_ADDRESS",
  RiskVault: "TACHI_RISK_VAULT_ADDRESS",
};

export function getAddress(name: ContractName): `0x${string}` {
  const fromEnv = process.env[ENV_ADDRESS[name]];
  if (fromEnv && /^0x[0-9a-fA-F]{40}$/.test(fromEnv)) return fromEnv as `0x${string}`;
  try {
    const record = loadDeployments();
    const address = record.contracts[name]?.address;
    if (address && /^0x[0-9a-fA-F]{40}$/.test(address)) return address as `0x${string}`;
  } catch {
    // fall through to the error below
  }
  throw new Error(`Missing ${ENV_ADDRESS[name]}. Run: npm run deploy:tachi`);
}

export function addressEnvName(name: ContractName): string {
  return ENV_ADDRESS[name];
}
