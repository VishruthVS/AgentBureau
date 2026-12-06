"use client";

import { useState } from "react";
import { Alert, Button, Card, Field, TextInput, Pre } from "@/components/ui";

export default function TachiControls() {
  const [token, setToken] = useState("");
  const [payee, setPayee] = useState("");
  const [spendAmount, setSpendAmount] = useState("1000000");
  const [spendExecute, setSpendExecute] = useState(false);
  const [riskTarget, setRiskTarget] = useState("");
  const [riskAmount, setRiskAmount] = useState("1000000");
  const [riskSubmit, setRiskSubmit] = useState(false);
  const [riskExecute, setRiskExecute] = useState(false);
  const [results, setResults] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");

  async function run(kind: "spend" | "risk") {
    setBusy(kind);
    setErrors((old) => ({ ...old, [kind]: "" }));
    try {
      const isSpend = kind === "spend";
      const res = await fetch(`/api/tachi/${kind}`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify(isSpend
          ? { payee, amount: spendAmount, category: "agentbureau:data", execute: spendExecute }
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
    <header><h1 className="text-2xl font-semibold text-white">Tachi Guarded Flows</h1><p className="mt-1 text-sm text-slate-400">Operator-only controls for SpendVault and RiskVault. Every action simulates contract policy first; the operator token stays in page memory.</p></header>
    <Card title="Operator access" subtitle="Required for all Tachi actions on this page.">
      <Field label="Operator token"><TextInput type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" /></Field>
    </Card>
    <Card title="SpendVault" subtitle="Amount is in test token base units (6 decimals). A rejected policy check never sends a transaction.">
      <div className="grid gap-3 md:grid-cols-2"><Field label="Payee EVM address"><TextInput value={payee} onChange={(e) => setPayee(e.target.value)} placeholder="0x…" /></Field><Field label="Amount in base units"><TextInput value={spendAmount} onChange={(e) => setSpendAmount(e.target.value)} inputMode="numeric" /></Field></div>
      <label className="mt-4 flex items-center gap-2 text-sm text-amber-200"><input type="checkbox" checked={spendExecute} onChange={(e) => setSpendExecute(e.target.checked)} />Execute the spend if policy allows</label>
      <div className="mt-4"><Button onClick={() => run("spend")} loading={busy === "spend"} disabled={!token || !payee || !!busy}>Simulate SpendVault policy</Button></div>
      {errors.spend && <div className="mt-3"><Alert tone="error">{errors.spend}</Alert></div>}{results.spend !== undefined && <div className="mt-3"><Pre data={results.spend} /></div>}
    </Card>
    <Card title="RiskVault" subtitle="Simulate first. Submission and execution are separate explicit choices; execution requires submission.">
      <div className="grid gap-3 md:grid-cols-2"><Field label="Target EVM address"><TextInput value={riskTarget} onChange={(e) => setRiskTarget(e.target.value)} placeholder="0x…" /></Field><Field label="Amount in base units"><TextInput value={riskAmount} onChange={(e) => setRiskAmount(e.target.value)} inputMode="numeric" /></Field></div>
      <div className="mt-4 space-y-2 text-sm text-amber-200"><label className="flex items-center gap-2"><input type="checkbox" checked={riskSubmit} onChange={(e) => { setRiskSubmit(e.target.checked); if (!e.target.checked) setRiskExecute(false); }} />Submit the proposal if within mandate</label><label className="flex items-center gap-2"><input type="checkbox" checked={riskExecute} disabled={!riskSubmit} onChange={(e) => setRiskExecute(e.target.checked)} />Execute the submitted proposal</label></div>
      <div className="mt-4"><Button onClick={() => run("risk")} loading={busy === "risk"} disabled={!token || !riskTarget || !!busy}>Check RiskVault action</Button></div>
      {errors.risk && <div className="mt-3"><Alert tone="error">{errors.risk}</Alert></div>}{results.risk !== undefined && <div className="mt-3"><Pre data={results.risk} /></div>}
    </Card>
  </div>;
}
