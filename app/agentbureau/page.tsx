"use client";

import { useState } from "react";
import type { DAppConnector as DAppConnectorType } from "@hashgraph/hedera-wallet-connect";
import {
  Alert,
  Button,
  Card,
  Field,
  LinkOut,
  Pill,
  Pre,
  Stat,
  TextInput,
} from "@/components/ui";
import { errorText, postJson, useStatus } from "@/components/use-status";

interface Challenge {
  network: string;
  scheme: string;
  payTo: string;
  amountTinybar: string;
  amountHbar: string;
  memo: string;
  jobId: string;
  expiresAt: string;
  instructions: string;
}

export default function AgentBureau() {
  const { status } = useStatus();
  const [target, setTarget] = useState("");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [paymentTxId, setPaymentTxId] = useState("");
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wallet, setWallet] = useState<{ accountId: string; connector: DAppConnectorType } | null>(null);
  const [walletBusy, setWalletBusy] = useState(false);

  async function requestReport() {
    setProgress(null);
    setChallenge(null);
    setPaymentTxId("");
    setBusy("request");
    setError(null);
    setResult(null);
    try {
      const { status: code, data } = await postJson("/api/agentbureau", { target });
      if (code === 402) {
        setChallenge((data as any).challenge);
      } else if (code >= 400) {
        setError(errorText(data));
      } else {
        setResult(data);
        setChallenge((data as any).challenge ?? null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  async function connectWallet() {
    setWalletBusy(true);
    setError(null);
    try {
      const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID;
      if (!projectId) throw new Error("Set NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID in your deployment environment first.");
      const [{ DAppConnector, HederaChainId, HederaJsonRpcMethod, HederaSessionEvent }, { LedgerId }] = await Promise.all([
        import("@hashgraph/hedera-wallet-connect"), import("@hiero-ledger/sdk"),
      ]);
      const connector = new DAppConnector(
        { name: "AgentBureau", description: "Hedera due diligence reports", url: window.location.origin, icons: [] },
        LedgerId.TESTNET,
        projectId,
        Object.values(HederaJsonRpcMethod),
        [HederaSessionEvent.AccountsChanged, HederaSessionEvent.ChainChanged],
        [HederaChainId.Testnet],
      );
      await connector.init({ logger: "error" });
      const session = await connector.openModal();
      const address = session.namespaces?.hedera?.accounts?.[0];
      const accountId = address?.split(":").at(-1);
      if (!accountId || !/^0\.0\.\d+$/.test(accountId)) throw new Error("No Hedera testnet account returned. Switch HashPack to testnet and reconnect.");
      setWallet({ accountId, connector });
      setTarget(accountId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally { setWalletBusy(false); }
  }

  async function verifyExternalPayment() {
    if (!challenge || !paymentTxId.trim()) return;
    setBusy("verify");
    setError(null);
    setProgress("Checking the submitted transaction on Hedera Mirror Node, then running the report workflow…");
    try {
      const run = await postJson("/api/agentbureau", { target, challenge, paymentTxId: paymentTxId.trim() });
      if (run.status >= 400) throw new Error(errorText(run.data));
      setResult(run.data);
      setChallenge(null);
      setPaymentTxId("");
      setProgress("AgentBureau complete.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setProgress(null);
    } finally {
      setBusy(null);
    }
  }

  async function payFromHashPack() {
    if (!challenge || !wallet) return;
    setBusy("wallet-pay"); setError(null); setProgress("Approve the exact payment in HashPack…");
    try {
      const [{ TransferTransaction, AccountId, Hbar }, { transactionToBase64String }] = await Promise.all([
        import("@hiero-ledger/sdk"), import("@hashgraph/hedera-wallet-connect"),
      ]);
      const tx = new TransferTransaction()
        .addHbarTransfer(AccountId.fromString(wallet.accountId), Hbar.fromTinybars(`-${challenge.amountTinybar}`))
        .addHbarTransfer(AccountId.fromString(challenge.payTo), Hbar.fromTinybars(challenge.amountTinybar))
        .setTransactionMemo(challenge.memo);
      const response = await wallet.connector.signAndExecuteTransaction({
        signerAccountId: `hedera:testnet:${wallet.accountId}`,
        transactionList: transactionToBase64String(tx),
      });
      const txId = response.result?.transactionId ?? (response as any).transactionId;
      setPaymentTxId(txId ?? ""); setProgress("Payment submitted. Verifying the exact memo and amount on Hedera…");
      const run = await postJson("/api/agentbureau", { target, challenge, ...(txId ? { paymentTxId: txId } : {}) });
      if (run.status >= 400) throw new Error(errorText(run.data));
      setResult(run.data); setChallenge(null); setPaymentTxId(""); setProgress("AgentBureau complete.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause)); setProgress(null);
    } finally { setBusy(null); }
  }

  const flow = result?.result;
  const payment = result?.payment ?? result?.proof;
  const nft = flow?.nft;
  const tokenId = status?.config?.hedera?.receiptTokenId;
  const nftUrl =
    tokenId && nft?.serials?.[0]
      ? `${status?.config?.hedera?.explorer}/token/${tokenId}?serial=${nft.serials[0]}`
      : undefined;

  return (
    <div className="space-y-6">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone="green">Idea 1</Pill>
          <Pill tone="slate">Paid report</Pill>
        </div>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">AgentBureau</h1>
        <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">
          A Hedera-native due-diligence service. It analyzes account history, HBAR and HTS activity, token supply and
          control keys, sells the evidence-backed report for HBAR, records its books on HCS, and issues an HTS receipt.
          It anchors each report hash on Tachi Signet. The agent pays configured data or subcontractor costs from its Hedera balance and pauses optional spending below its float threshold.
        </p>
      </header>

      <Card title="Request a Hedera report" subtitle="Analyze a Hedera testnet account or HTS token using Mirror Node evidence.">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          {wallet ? <Pill tone="green">HashPack connected · {wallet.accountId}</Pill> : <Button variant="ghost" onClick={connectWallet} loading={walletBusy}>Connect HashPack</Button>}
          {wallet && <button type="button" className="text-xs text-slate-500 underline" onClick={() => setWallet(null)}>Disconnect</button>}
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="Hedera account or token ID" hint="Example: 0.0.123456. The report covers recent transactions, token relationships, supply, and control metadata.">
            <TextInput
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              placeholder="0.0.123456"
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button onClick={requestReport} loading={busy === "request"} disabled={!target || !!busy}>
              Get x402 payment request
            </Button>
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-600">Connect HashPack here to fill your account automatically, or enter an account or token ID to analyze.</p>
        {progress && <div role="status" aria-live="polite" className="mt-3 rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2 text-sm text-cyan-900">{progress}</div>}
        {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
      </Card>

      {challenge && (
        <Card
          title="x402 payment request"
          subtitle="Review the amount, recipient, and memo below. Nothing is sent until you choose Pay with HashPack."
          right={<Pill tone="amber">HTTP 402</Pill>}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <Stat label="Amount" value={`${challenge.amountHbar} ℏ`} hint={`${challenge.amountTinybar} tinybar`} />
            <Stat label="Pay to" value={challenge.payTo} hint={challenge.network} />
            <Stat label="Memo" value={<span className="font-mono text-xs">{challenge.memo}</span>} />
            <Stat label="Job id" value={<span className="font-mono text-xs">{challenge.jobId}</span>} />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {wallet && <Button onClick={payFromHashPack} loading={busy === "wallet-pay"} disabled={!!busy}>Pay {challenge.amountHbar} ℏ</Button>}
          </div>
          <p className="mt-2 text-xs text-slate-500">HashPack will ask you to approve the exact amount, recipient and memo.</p>
          <details className="mt-4">
            <summary className="text-xs font-medium text-slate-600">Already paid from another wallet?</summary>
          <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
            <Field label="External payment transaction ID" hint="Pay the exact amount to the address above with the exact memo first.">
              <TextInput value={paymentTxId} onChange={(event) => setPaymentTxId(event.target.value)} placeholder="0.0.x@timestamp" />
            </Field>
            <Button variant="ghost" onClick={verifyExternalPayment} loading={busy === "verify"} disabled={!!busy || !paymentTxId.trim()}>
              Verify payment &amp; run
            </Button>
          </div>
          </details>
          <div className="mt-3">
            <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <summary className="text-xs font-medium text-slate-700">View payment request data</summary>
              <div className="mt-2"><Pre data={challenge} maxHeight="10rem" /></div>
            </details>
          </div>
        </Card>
      )}

      {flow && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Safety indicator" value={`${flow.report.score}/100`} hint={`${flow.report.verdict} risk · ${(flow.report.evidence as any)?.scoreModel?.confidence ?? "unknown"} confidence`} />
            <Stat label="Report hash" value={<span className="font-mono text-[11px]">{flow.report.contentHash.slice(0, 18)}…</span>} />
            <Stat label="Cycle profit" value="see ledger" hint="revenue minus configured data/subcontractor cost" />
            <Stat
              label="Receipt NFT"
              value={nft?.serials?.[0] ? `serial ${nft.serials[0]}` : nft ? "minted" : "not minted"}
              hint={flow.nftWarning ?? tokenId ?? "HTS_RECEIPT_TOKEN_ID"}
            />
          </div>

          <Card title={<span className="text-lg">Report for {flow.report.target}</span>} subtitle={`Collected ${new Date(flow.report.evidence?.collectedAt ?? Date.now()).toLocaleString()} · Based on Hedera Mirror Node public data`}>
            <div className="mb-5 flex flex-wrap gap-2 text-xs">
              {payment && (
                <LinkOut href={payment.explorerUrl}>payment tx (HashScan)</LinkOut>
              )}
              {flow.anchor?.explorerUrl && <LinkOut href={flow.anchor.explorerUrl}>Tachi report anchor</LinkOut>}
              {nft?.explorerUrl && <LinkOut href={nft.explorerUrl}>NFT mint tx</LinkOut>}
              {nftUrl && <LinkOut href={nftUrl}>NFT on HashScan</LinkOut>}
            </div>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(260px,0.75fr)]">
              <section className="rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Overall assessment</div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-5xl font-semibold tracking-tight text-slate-950">{flow.report.score}</span>
                      <span className="text-sm text-slate-500">/ 100</span>
                    </div>
                    <p className="mt-2 text-sm leading-6 text-slate-700">
                      {flow.report.verdict === "low"
                        ? "The observed signals are relatively healthy. Start with small limits and keep monitoring."
                        : flow.report.verdict === "medium"
                          ? "The account may be usable with limits. Review custody and administrator controls before larger exposure."
                          : "The observed signals call for manual review and strict limits before transacting."}
                    </p>
                  </div>
                  <Pill tone={flow.report.verdict === "low" ? "green" : flow.report.verdict === "medium" ? "amber" : "red"}>
                    {flow.report.verdict} observed risk
                  </Pill>
                </div>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-200">
                  <div className="h-full rounded-full bg-emerald-700" style={{ width: `${Math.max(0, Math.min(100, flow.report.score))}%` }} />
                </div>
                <p className="mt-2 text-xs text-slate-500">Higher scores mean more favorable observed signals. This is a heuristic, not a probability or security audit.</p>
              </section>

              <section className="grid grid-cols-2 gap-3">
                <Stat label="Confidence" value={flow.report.scoreModel?.confidence ?? "unknown"} />
                <Stat label="Evidence coverage" value={`${flow.report.scoreModel?.coverage ?? 0}%`} />
                <Stat label="Signals assessed" value={`${flow.report.scoreModel?.factors?.filter((factor: any) => factor.score !== undefined).length ?? 0} of ${flow.report.scoreModel?.factors?.length ?? 0}`} />
                <Stat label="Report fingerprint" value={<span className="font-mono text-xs">{flow.report.contentHash.slice(0, 12)}…</span>} hint="On-chain anchor linked above" />
              </section>
            </div>

            <section className="mt-6">
              <div className="mb-3 flex items-end justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">What we checked</h3>
                  <p className="mt-1 text-xs text-slate-600">Each factor contributes to the overall indicator. “Not assessed” means the public data did not support a score.</p>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {(flow.report.scoreModel?.factors ?? []).map((factor: any) => (
                  <article key={factor.name} className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-semibold text-slate-900">{factor.name}</h4>
                        <p className="mt-1 text-xs leading-5 text-slate-600">{factor.rationale}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-lg font-semibold text-slate-900">{factor.score === undefined ? "—" : `${factor.score}`}</div>
                        <div className="text-[10px] text-slate-500">{factor.score === undefined ? "not assessed" : `/ 100 · ${factor.weight}%`}</div>
                      </div>
                    </div>
                    {factor.score !== undefined && <div className="mt-3 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-sky-700" style={{ width: `${Math.max(0, Math.min(100, factor.score))}%` }} /></div>}
                  </article>
                ))}
              </div>
            </section>

            <section className="mt-6">
              <h3 className="text-sm font-semibold text-slate-900">Recommended guardrails</h3>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ["Per transaction", flow.report.score >= 75 ? "Up to 5% of treasury" : flow.report.score >= 50 ? "Up to 2% of treasury" : "Up to 0.5% of treasury"],
                  ["Daily limit", flow.report.score >= 75 ? "Up to 15% of treasury" : flow.report.score >= 50 ? "Up to 5% of treasury" : "Up to 1% of treasury"],
                  ["Counterparties", "Use an allowlist"],
                  ["Payment cooldown", "15 minutes"],
                ].map(([label, value]) => <div key={label} className="rounded-lg bg-emerald-50 px-3 py-2"><div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-800">{label}</div><div className="mt-1 text-xs font-medium text-emerald-950">{value}</div></div>)}
              </div>
            </section>

            <details className="mt-6 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <summary className="text-sm font-semibold text-slate-800">Detailed evidence ({flow.report.evidence?.items?.length ?? 0} items)</summary>
              <div className="mt-3 divide-y divide-slate-200">
                {(flow.report.evidence?.items ?? []).map((item: any, index: number) => (
                  <div key={`${item.label}-${index}`} className="grid gap-1 py-3 sm:grid-cols-[190px_1fr] sm:gap-4">
                    <div className="text-xs font-medium text-slate-600">{item.label}</div>
                    <div className="break-words text-sm leading-6 text-slate-800">{item.url ? <LinkOut href={item.url}>{item.value}</LinkOut> : item.value}</div>
                  </div>
                ))}
              </div>
            </details>

            <details className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <summary className="text-sm font-semibold text-slate-800">Methodology and limitations</summary>
              <p className="mt-3 text-sm leading-6 text-slate-700">AgentBureau Hedera v3 is a deterministic, hand-weighted indicator, not machine learning, a calibrated probability, security audit or comprehensive forensic review. It uses a bounded recent transaction sample and public Mirror Node account/token metadata. Missing evidence pulls the indicator toward neutral and lowers confidence. Account age and counterparty diversity are weak context signals, not proof of trust or wrongdoing. It cannot establish beneficial ownership, intent, or off-chain facts; it is not financial advice.</p>
              <div className="mt-3"><Pre data={flow.report.markdown} maxHeight="24rem" /></div>
            </details>

            <details className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <summary className="text-sm font-semibold text-slate-800">Raw technical record</summary>
              <p className="mb-2 mt-2 text-xs text-slate-600">Full response returned by the workflow, for auditors and developers.</p>
              <Pre data={result} maxHeight="30rem" />
            </details>
          </Card>
        </>
      )}
    </div>
  );
}
