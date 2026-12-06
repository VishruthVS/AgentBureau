"use client";

import { useState } from "react";
import { Alert, Button, Card, Field, TextInput, Pre } from "@/components/ui";

export default function TachiControls() {
  const [token, setToken] = useState("");
  const [payee, setPayee] = useState("");
  const [spendAmount, setSpendAmount] = useState("1000000");
  const [spendExecute, setSpendExecute] = useState(false);
  const [spendRiskOverride, setSpendRiskOverride] = useState(false);
  const [riskTarget, setRiskTarget] = useState("");
  const [riskAmount, setRiskAmount] = useState("1000000");
  const [riskSubmit, setRiskSubmit] = useState(false);
  const [riskExecute, setRiskExecute] = useState(false);
  const [results, setResults] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const spendOutcome = results.spend as {
    verdict?: string;
    policy?: { allowed?: boolean };
    risk?: { decision?: string; confidence?: string; reason?: string };
    execution?: { executed?: boolean; blockedReason?: string; riskOverrideUsed?: boolean };
  } | undefined;
  const spendRiskDenied = spendOutcome?.risk?.decision === "deny";

  async function run(kind: "spend" | "risk") {
    setBusy(kind);
    setErrors((old) => ({ ...old, [kind]: "" }));
    try {
      const isSpend = kind === "spend";
      const res = await fetch(`/api/tachi/${kind}`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify(isSpend
          ? { payee, amount: spendAmount, category: "agentbureau:data", execute: spendExecute, acknowledgeRiskDeny: spendRiskOverride }
          : { target: riskTarget, amount: riskAmount, submit: riskSubmit, execute: riskExecute }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? data.error ?? `HTTP ${res.status}`);
      setResults((old) => ({ ...old, [kind]: data }));
    } catch (error) {
      setErrors((old) => ({ ...old, [kind]: error instanceof Error ? error.message : String(error) }));
    } finally { setBusy(""); }
  }

  return <div className="space-y-5">
    <header><h1 className="text-2xl font-semibold text-slate-950">Tachi Guarded Flows</h1><p className="mt-1 text-sm text-slate-600">Operator-only controls for SpendVault and RiskVault. Every action simulates contract policy first; the operator token stays in page memory.</p></header>
    <Card title="Operator access" subtitle="Required for all Tachi actions on this page.">
      <Field label="Operator token"><TextInput type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" /></Field>
    </Card>
    <Card title="SpendVault" subtitle="Amount is in test token base units (6 decimals). Contract policy and risk assessment are separate checks.">
      <Alert tone="info">A contract policy pass is not a risk approval. The risk check runs before any spend; a deny blocks execution unless you explicitly acknowledge the risk after reviewing the simulation.</Alert>
      <div className="mt-3 grid gap-3 md:grid-cols-2"><Field label="Payee EVM address"><TextInput value={payee} onChange={(e) => { setPayee(e.target.value); setSpendExecute(false); setSpendRiskOverride(false); setResults((old) => ({ ...old, spend: undefined })); }} placeholder="0x…" /></Field><Field label="Amount in base units"><TextInput value={spendAmount} onChange={(e) => { setSpendAmount(e.target.value); setSpendExecute(false); setSpendRiskOverride(false); setResults((old) => ({ ...old, spend: undefined })); }} inputMode="numeric" /></Field></div>
      <label className="mt-4 flex items-center gap-2 text-sm text-amber-900"><input type="checkbox" checked={spendExecute} onChange={(e) => setSpendExecute(e.target.checked)} />Execute after policy and risk checks</label>
      {spendRiskDenied && <div className="mt-3 space-y-2"><Alert tone="warn">Risk assessment: DENY ({spendOutcome?.risk?.confidence ?? "unknown"} confidence). {spendOutcome?.risk?.reason ?? "Review the risk result before proceeding."} {spendOutcome?.policy?.allowed ? "SpendVault contract policy allows this payee, but execution is blocked unless you explicitly acknowledge the risk." : "The contract policy also rejects this payee."}</Alert><label className="flex items-start gap-2 text-sm text-amber-900"><input type="checkbox" checked={spendRiskOverride} disabled={!spendExecute} onChange={(e) => setSpendRiskOverride(e.target.checked)} className="mt-1" />I reviewed the risk denial and authorize this test-token spend to proceed under SpendVault contract policy.</label></div>}
      <div className="mt-4"><Button onClick={() => run("spend")} loading={busy === "spend"} disabled={!token || !payee || !!busy}>{spendExecute ? "Check policy and execute" : "Simulate policy and risk"}</Button></div>
      {errors.spend && <div className="mt-3"><Alert tone="error">{errors.spend}</Alert></div>}{results.spend !== undefined && <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"><summary className="text-xs font-medium text-slate-700">View policy and execution details</summary><div className="mt-2"><Pre data={results.spend} /></div></details>}
    </Card>
    <Card title="RiskVault" subtitle="Simulate first. Submission and execution are separate explicit choices; execution requires submission.">
      <div className="grid gap-3 md:grid-cols-2"><Field label="Target EVM address"><TextInput value={riskTarget} onChange={(e) => setRiskTarget(e.target.value)} placeholder="0x…" /></Field><Field label="Amount in base units"><TextInput value={riskAmount} onChange={(e) => setRiskAmount(e.target.value)} inputMode="numeric" /></Field></div>
      <div className="mt-4 space-y-2 text-sm text-amber-900"><label className="flex items-center gap-2"><input type="checkbox" checked={riskSubmit} onChange={(e) => { setRiskSubmit(e.target.checked); if (!e.target.checked) setRiskExecute(false); }} />Submit the proposal if within mandate</label><label className="flex items-center gap-2"><input type="checkbox" checked={riskExecute} disabled={!riskSubmit} onChange={(e) => setRiskExecute(e.target.checked)} />Execute the submitted proposal</label></div>
      <div className="mt-4"><Button onClick={() => run("risk")} loading={busy === "risk"} disabled={!token || !riskTarget || !!busy}>Check RiskVault action</Button></div>
      {errors.risk && <div className="mt-3"><Alert tone="error">{errors.risk}</Alert></div>}{results.risk !== undefined && <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"><summary className="text-xs font-medium text-slate-700">View proposal and execution details</summary><div className="mt-2"><Pre data={results.risk} /></div></details>}
    </Card>
  </div>;
}
