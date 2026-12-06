"use client";

import { useState } from "react";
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

  async function payAndRun() {
    if (!challenge) return;
    setBusy("pay");
    setError(null);
    setProgress("Sending the quoted HBAR and waiting for Hedera Mirror Node confirmation. Indexing can take several seconds.");
    try {
      const pay = await postJson("/api/pay", {
        idea: "agentbureau",
        amountTinybar: challenge.amountTinybar,
        jobId: challenge.jobId,
      });
      if (pay.status >= 400) {
        const submitted = (pay.data as any).payment;
        if (submitted?.txId) {
          setPaymentTxId(submitted.txId);
          setChallenge((pay.data as any).challenge ?? challenge);
          setProgress(null);
          throw new Error(`HBAR was submitted as ${submitted.txId}, but Mirror Node verification is still pending. The transaction ID is saved below; click “Verify payment & run” to retry without sending another payment.`);
        }
        throw new Error(errorText(pay.data));
      }
      const txId = (pay.data as any).payment.txId;
      setPaymentTxId(txId);
      setProgress("Payment confirmed. Analyzing Hedera account/token evidence, recording the HCS ledger entries, anchoring the report on Tachi, and issuing the HTS receipt.");
      const run = await postJson("/api/agentbureau", {
        target: target,
        challenge,
        paymentTxId: txId,
      });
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

  async function oneClick() {
    setBusy("auto");
    setError(null);
    setResult(null);
    setChallenge(null);
    setPaymentTxId("");
    setProgress("Getting the AgentBureau 402 payment quote…");
    try {
      const quote = await postJson("/api/agentbureau", { target });
      if (quote.status !== 402) {
        throw new Error(quote.status >= 400 ? errorText(quote.data) : "The server did not return a payment challenge.");
      }
      const nextChallenge = (quote.data as any).challenge as Challenge;
      setChallenge(nextChallenge);
      setProgress("Sending the quoted HBAR and waiting for Hedera Mirror Node confirmation. Indexing can take several seconds.");
      const pay = await postJson("/api/pay", {
        idea: "agentbureau",
        amountTinybar: nextChallenge.amountTinybar,
        jobId: nextChallenge.jobId,
      });
      if (pay.status >= 400) {
        const submitted = (pay.data as any).payment;
        if (submitted?.txId) {
          setPaymentTxId(submitted.txId);
          setChallenge((pay.data as any).challenge ?? challenge);
          setProgress(null);
          throw new Error(`HBAR was submitted as ${submitted.txId}, but Mirror Node verification is still pending. The transaction ID is saved below; click “Verify payment & run” to retry without sending another payment.`);
        }
        throw new Error(errorText(pay.data));
      }
      const txId = (pay.data as any).payment.txId;
      setPaymentTxId(txId);
      setProgress("Payment confirmed. Analyzing Hedera account/token evidence, recording the HCS ledger entries, anchoring the report on Tachi, and issuing the HTS receipt.");
      const run = await postJson("/api/agentbureau", {
        target,
        challenge: nextChallenge,
        paymentTxId: txId,
      });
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

  const flow = result?.result;
  const payment = result?.payment ?? result?.proof;
  const nft = flow?.nft;
  const tokenId = status?.config?.hedera?.receiptTokenId;
  // The demo payer endpoint is intentionally blocked in production to prevent
  // visitors from spending the server's configured Hedera account balance.
  const demoPayerEnabled = process.env.NODE_ENV !== "production" && !status?.demoCustomerMissing?.length;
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
        <h1 className="mt-2 text-2xl font-semibold text-white">AgentBureau</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-400">
          A Hedera-native due-diligence service. It analyzes account history, HBAR and HTS activity, token supply and
          control keys, sells the evidence-backed report for HBAR, records its books on HCS, and issues an HTS receipt.
          It anchors each report hash on Tachi Signet. The agent pays configured data or subcontractor costs from its Hedera balance and pauses optional spending below its float threshold.
        </p>
      </header>

      <Card title="Request a Hedera report" subtitle="Analyze a Hedera testnet account or HTS token using Mirror Node evidence.">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="Hedera account or token ID" hint="Example: 0.0.123456. The report covers recent transactions, token relationships, supply, and control metadata.">
            <TextInput
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              placeholder="0.0.123456"
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={requestReport} loading={busy === "request"} disabled={!target || !!busy}>
              Show 402 challenge
            </Button>
            <Button onClick={oneClick} loading={busy === "auto"} disabled={!target || !!busy || !demoPayerEnabled}>
              {process.env.NODE_ENV === "production" ? "Demo payer disabled in production" : "Pay &amp; run"}
            </Button>
          </div>
        </div>
        {demoPayerEnabled && <p className="mt-2 text-xs text-amber-300/80">The configured demo payer is for local testing only. Its payment is logged as capital, not qualifying revenue.</p>}
        {process.env.NODE_ENV === "production" && <p className="mt-2 text-xs text-slate-400">To run a paid report here, pay the challenge from an external Hedera testnet wallet and enter its transaction ID below.</p>}
        {progress && <div role="status" aria-live="polite" className="mt-3 rounded-lg border border-cyan-900/70 bg-cyan-950/30 px-3 py-2 text-sm text-cyan-200">{progress}</div>}
        {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
      </Card>

      {challenge && (
        <Card
          title="Payment challenge"
          subtitle={demoPayerEnabled ? "Pay from any Hedera testnet wallet, then submit its transaction ID, or use the optional demo payer." : "Pay from an external Hedera testnet wallet, then submit its transaction ID to run the report."}
          right={<Pill tone="amber">402</Pill>}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <Stat label="Amount" value={`${challenge.amountHbar} ℏ`} hint={`${challenge.amountTinybar} tinybar`} />
            <Stat label="Pay to" value={challenge.payTo} hint={challenge.network} />
            <Stat label="Memo" value={<span className="font-mono text-xs">{challenge.memo}</span>} />
            <Stat label="Job id" value={<span className="font-mono text-xs">{challenge.jobId}</span>} />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={payAndRun} loading={busy === "pay" || busy === "auto"} disabled={!!busy || !!paymentTxId.trim() || !demoPayerEnabled}>
              {busy === "pay" || busy === "auto" ? "Sending HBAR and verifying…" : paymentTxId.trim() ? "Payment submitted — verify below" : demoPayerEnabled ? "Pay with demo customer & verify" : "Demo payer disabled in production"}
            </Button>
            <span className="self-center text-xs text-slate-500">
              {!demoPayerEnabled
                ? "Demo payments are disabled on the deployed site. Pay from an independent wallet and submit its transaction ID."
                : status?.demoCustomerMissing?.length
                ? "Optional one-click payer is not configured. Pay from another testnet account and enter its transaction ID."
                : "Development test only: demo payments are logged as capital, never revenue. Use an independent customer wallet for hackathon revenue evidence."}
            </span>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
            <Field label="External payment transaction ID" hint="Pay the exact amount to the address above with the exact memo first.">
              <TextInput value={paymentTxId} onChange={(event) => setPaymentTxId(event.target.value)} placeholder="0.0.x@timestamp" />
            </Field>
            <Button variant="ghost" onClick={verifyExternalPayment} loading={busy === "verify"} disabled={!!busy || !paymentTxId.trim()}>
              Verify payment &amp; run
            </Button>
          </div>
          <div className="mt-3">
            <Pre data={challenge} maxHeight="10rem" />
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

          <Card title={flow.report.target} subtitle="Generated from live evidence. Rendered as text so nothing is hidden.">
            <div className="mb-3 flex flex-wrap gap-2 text-xs">
              {payment && (
                <LinkOut href={payment.explorerUrl}>payment tx (HashScan)</LinkOut>
              )}
              {flow.anchor?.explorerUrl && <LinkOut href={flow.anchor.explorerUrl}>Tachi report anchor</LinkOut>}
              {nft?.explorerUrl && <LinkOut href={nft.explorerUrl}>NFT mint tx</LinkOut>}
              {nftUrl && <LinkOut href={nftUrl}>NFT on HashScan</LinkOut>}
            </div>
            <Pre data={flow.report.markdown} maxHeight="36rem" />
          </Card>

          <Card title="Flow record" subtitle="Hedera evidence, score factors, and transaction references returned by the report workflow.">
            <Pre data={result} maxHeight="30rem" />
          </Card>
        </>
      )}
    </div>
  );
}
