"use client";

import { useCallback, useEffect, useState } from "react";

export interface StatusPayload {
  ok: boolean;
  missing: string[];
  demoCustomerMissing: string[];
  optionalMissing: string[];
  config: {
    network: string;
    agent: { name: string; version: string; protocol: string; domain: string; skills: number[] };
    hedera: {
      accountId: string;
      topicId: string;
      receiptTokenId: string;
      subscriptionTokenId: string;
      mirrorNode: string;
      explorer: string;
    };
    tachi: {
      rpc: string;
      explorer: string;
      token: string;
      registry: string;
      escrow: string;
      spendVault: string;
      receiptAnchor: string;
      riskVault: string;
    };
    prices: {
      agentBureauTinybar: string;
      agentShieldTinybar: string;
      signalTinybar: string;
      subscriptionTinybar: string;
    };
  };
  hedera: Record<string, any>;
  tachi: Record<string, any>;
}

export function useStatus() {
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? data.error ?? `status ${res.status}`);
      setStatus(data as StatusPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { status, error, loading, reload };
}

export async function postJson<T = any>(url: string, body: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

export function errorText(data: any): string {
  if (!data) return "Request failed";
  if (typeof data === "string") return data;
  if (data.message) return String(data.message);
  if (data.error) return `${data.error}${data.missing ? `: ${data.missing.join(", ")}` : ""}`;
  return "Request failed";
}
