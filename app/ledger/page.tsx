"use client";

import { useEffect, useState } from "react";
import { Alert, Card, LinkOut, Pill, Pre, Stat } from "@/components/ui";

const ideaNames: Record<string, string> = {
  agentbureau: "AgentBureau",
};

const typeTone: Record<string, "green" | "red" | "amber" | "sky" | "slate"> = {
  revenue: "green",
  cost: "red",
  capital: "sky",
  decision: "amber",
  delivery: "sky",
  refund: "amber",
};

export default function Ledger() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [auto, setAuto] = useState(true);
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const res = await fetch("/api/ledger", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? json.error ?? `status ${res.status}`);
      setData(json);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    if (!auto) return;
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [auto]);

  const hbar = data?.summary?.hbar;
  const usdc = data?.summary?.tachiUsdc;
  const tachiSats = data?.summary?.tachiSats;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Ledger</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            The local index and the public HCS topic. Revenue is external customer money; capital is never counted as
            revenue.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={auto} onChange={(event) => setAuto(event.target.checked)} />
          auto-refresh 5s
        </label>
      </header>

      {loading && !data && !error && <Alert tone="info">Loading local ledger and public HCS messages…</Alert>}
      {error && <Alert tone="error">{error}</Alert>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="HBAR revenue" value={hbar ? `${hbar.revenue} ℏ` : "—"} hint={`${hbar?.events ?? 0} events`} />
        <Stat label="HBAR cost" value={hbar ? `${hbar.cost} ℏ` : "—"} />
        <Stat label="Gross profit" value={hbar ? `${hbar.grossProfit} ℏ` : "—"} hint={hbar ? `margin ${(hbar.margin * 100).toFixed(1)}%` : undefined} />
        <Stat label="Tachi" value={usdc ? `${usdc.revenue} in / ${usdc.cost} out` : "—"} hint="escrow test asset" />
        <Stat label="Tachi gas" value={tachiSats ? `${tachiSats.cost} sats` : "—"} hint="Signet execution fees" />
      </div>

      <Card title="By business" subtitle="AgentBureau HBAR revenue, operating costs and decisions.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="py-2 pr-3">Business</th>
                <th className="py-2 pr-3">HBAR revenue</th>
                <th className="py-2 pr-3">HBAR cost</th>
                <th className="py-2 pr-3">HBAR gross</th>
                <th className="py-2 pr-3">Tachi net</th>
                <th className="py-2 pr-3">Margin</th>
                <th className="py-2">Events</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(data?.byIdea ?? {}).map(([idea, row]: [string, any]) => (
                <tr key={idea} className="border-b border-slate-100 text-slate-700">
                  <td className="py-2 pr-3 font-medium text-slate-900">{ideaNames[idea] ?? idea}</td>
                  <td className="py-2 pr-3">{row.revenue} ℏ</td>
                  <td className="py-2 pr-3">{row.cost} ℏ</td>
                  <td className={`py-2 pr-3 ${row.grossProfit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                    {row.grossProfit} ℏ
                  </td>
                  <td className={`py-2 pr-3 ${(row.tachiUsdc?.grossProfit ?? 0) >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                    {row.tachiUsdc ? `${row.tachiUsdc.revenue} in / ${row.tachiUsdc.cost} out` : "—"}
                  </td>
                  <td className="py-2 pr-3">{(row.margin * 100).toFixed(1)}%</td>
                  <td className="py-2">{row.events}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Events" subtitle="Newest first. Explorer links point at the actual Hedera or Tachi transaction.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead className="text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="py-2 pr-3">Time</th>
                <th className="py-2 pr-3">Business</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3 text-right">Amount</th>
                <th className="py-2 pr-3">Counterparty</th>
                <th className="py-2 pr-3">Memo</th>
                <th className="py-2 pr-3">Tx</th>
                <th className="py-2">HCS</th>
              </tr>
            </thead>
            <tbody>
              {(data?.ledger ?? []).map((event: any) => (
                <tr key={event.id} className="border-b border-slate-100 text-slate-700">
                  <td className="py-2 pr-3 whitespace-nowrap text-slate-500">{new Date(event.ts).toLocaleTimeString()}</td>
                  <td className="py-2 pr-3">{ideaNames[event.idea] ?? event.idea}</td>
                  <td className="py-2 pr-3">
                    <Pill tone={typeTone[event.type] ?? "slate"}>{event.type}</Pill>
                  </td>
                  <td className={`py-2 pr-3 text-right ${event.type === "revenue" ? "text-emerald-700" : event.type === "cost" ? "text-rose-700" : ""}`}>
                    {event.amount} {event.asset === "HBAR" ? "ℏ" : event.asset === "TACHI_SATS" ? "sats" : "tUSDC"}
                  </td>
                  <td className="max-w-[10rem] truncate py-2 pr-3 font-mono text-[10px]">{event.counterparty}</td>
                  <td className="max-w-[16rem] truncate py-2 pr-3">{event.memo}</td>
                  <td className="py-2 pr-3">
                    {event.explorerUrl ? <LinkOut href={event.explorerUrl}>open</LinkOut> : "—"}
                  </td>
                  <td className="py-2">
                    {event.hcsStatus === "confirmed" ? (
                      <Pill tone="green">#{event.hcsSequence}</Pill>
                    ) : (
                      <Pill tone={event.hcsStatus === "failed" ? "red" : "slate"}>{event.hcsStatus ?? "local"}</Pill>
                    )}
                  </td>
                </tr>
              ))}
              {(data?.ledger ?? []).length === 0 && (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-500">
                    No events yet. Complete a paid service request to create the first revenue line.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="HCS messages" subtitle="Decoded from the public topic via the Mirror Node.">
          {data?.hcs?.error && <Alert tone="warn">{data.hcs.error}</Alert>}
          <div className="mt-2 space-y-2">
            {(data?.hcs?.messages ?? []).map((message: any) => (
              <div key={message.sequence} className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500">
                  <span>seq #{message.sequence}</span>
                  <LinkOut href={message.explorerUrl}>HashScan</LinkOut>
                </div>
                <details>
                  <summary className="text-xs font-medium text-slate-700">View message data</summary>
                  <div className="mt-2"><Pre data={message.message} maxHeight="10rem" /></div>
                </details>
              </div>
            ))}
            {!!data && (data?.hcs?.messages ?? []).length === 0 && (
              <p className="text-xs text-slate-500">
                {data?.hcs?.error ? "Could not load HCS messages; see the error above." : "No HCS messages found for this topic."}
              </p>
            )}
          </div>
        </Card>

        <Card title="Recent artifacts" subtitle="Reports, signals and jobs stored by the service layer.">
          <div className="space-y-3">
            {(data?.reports ?? []).map((report: any) => (
              <div key={report.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-900">report {report.target}</span>
                  <Pill tone="green">{report.score}/100</Pill>
                </div>
                <div className="mt-1 text-slate-500">{new Date(report.createdAt).toLocaleString()}</div>
              </div>
            ))}
            {(data?.signals ?? []).map((signal: any) => (
              <div key={signal.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-900">{signal.pair}</span>
                  <Pill tone={signal.signal === "long" ? "green" : signal.signal === "short" ? "red" : "slate"}>
                    {signal.signal}
                  </Pill>
                </div>
                <div className="mt-1 text-slate-500">
                  ${signal.price} · {signal.source}
                </div>
              </div>
            ))}
            {(data?.jobs ?? []).map((job: any) => (
              <div key={job.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-900">
                    {ideaNames[job.idea]} job
                  </span>
                  <Pill tone={job.status === "approved" || job.status === "delivered" ? "green" : "slate"}>{job.status}</Pill>
                </div>
                <div className="mt-1 font-mono text-[10px] text-slate-500">{job.id}</div>
              </div>
            ))}
            {(data?.reports ?? []).length + (data?.signals ?? []).length + (data?.jobs ?? []).length === 0 && (
              <p className="text-xs text-slate-500">No artifacts yet.</p>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
