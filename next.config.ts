import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@hiero-ledger/sdk", "@tachibtc/tachi-sdk-ts", "solc"],
  typedRoutes: false,
  outputFileTracingIncludes: {
    "/api/agentbureau": ["./lib/tachi-artifacts.json", "./lib/tachi-deployments.json"],
    "/api/a2a": ["./lib/tachi-artifacts.json", "./lib/tachi-deployments.json"],
    "/api/status": ["./lib/tachi-deployments.json"],
  },
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
