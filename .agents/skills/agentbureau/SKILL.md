---
name: agentbureau
description: Project-specific guidance for implementing, configuring, reviewing, and preparing the AgentBureau hackathon app in this repository.
---

# AgentBureau

Use this skill only for work in this AgentBureau repository. The app combines a paid Hedera report service with Tachi Signet contract flows and a local revenue/cost ledger.

## Project constraints

- Keep Hedera on testnet and Tachi on Signet. Never move this demo to mainnet or use production funds without a separate explicit request.
- Read `.env` without printing values. Never put secrets in source, `NEXT_PUBLIC_*`, findings, chat, or public logs. `.env` must remain git-ignored and mode `0600` where supported.
- For configuration checks, report variable names only. The runtime validator is `missingFor("demo")` in `lib/env.ts`.
- The Tachi signer is a 32-byte secp256k1 private key encoded as hex. It is not derivable from a contract address and is not supplied by the repository. The key must own spendable Tachi VTXOs. Tachi's EVM guide says a key from a `tb1p…` wallet must use its BIP-86 tweaked output private key; do not substitute an unrelated or untweaked wallet key. See https://docs.tachibtc.com/evm/.
- Keep recovery safe: a paid job must resume using its original payment transaction and job ID. Do not create a second customer charge or blindly repeat an ambiguous provider transfer.
- In local development, a verified `DEMO_CUSTOMER_ACCOUNT_ID` payment can exercise the paid report flow but must be recorded as capital, never revenue. Production demo-payer routes stay disabled. The report UI should clearly label this distinction.
- Clear the challenge after successful delivery and disable the demo-pay button once a payment transaction ID is saved. If a different verified demo payment reuses an already-delivered job ID, return the saved report and refund that duplicate payment to the verified payer; record it as a refund and account for the network fee.
- Distinguish source-level safeguards from demonstrated external qualification. Code cannot prove that a payer is independent, that a public transaction occurred, or that a demo video/repository has been published.

## Current project findings

Read [FINDINGS.md](../../../FINDINGS.md) before making claims about readiness. Update it when a finding changes, and never store private values there.

Current known setup state: `HCS_TOPIC_ID`, `HTS_RECEIPT_TOKEN_ID`, all six deployed contract addresses, and `TACHI_PRIVATE_KEY` are present in the local `.env`. The `/api/status` check sees the Tachi signer. A demo-payer transaction is confirmed, and the Mirror Node verifier now reads its `memo_base64` field. Recheck runtime status if the environment changes.

## Validation

After code changes, run `npm run typecheck` and `npm run build`. For UI work, inspect the affected page and test only flows that do not create external transactions unless the user explicitly authorized those transactions. Refresh FINDINGS.md after verification.
