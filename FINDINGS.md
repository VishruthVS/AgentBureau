# AgentBureau review findings

Updated: 2026-12-06

## Current implementation status

| Finding | Status | Evidence / remaining action |
|---|---|---|
| Public server-funded payer could spend the agent's key | Fixed in code | Production demo-payer endpoints are disabled; external callers submit their own payment transaction. |
| Builder or demo-wallet payments could be recognized as customer revenue | Fixed in code | Configured internal payer accounts are excluded. A real independent counterparty payment still needs to be demonstrated. |
| Paid report recovery after a mid-flow failure | Implemented | Same verified payment/job can resume. Provider-cost recovery checks Mirror Node and avoids blind duplicate sends when the outcome is ambiguous. |
| Mirror Node rejected a successful demo payment | Fixed and reproduced | Mirror Node returns the transfer memo as `memo_base64`; verifier now decodes that field. The submitted 15 HBAR transaction `0.0.4814465-1796555850-549830269` verifies successfully ([HashScan](https://hashscan.io/testnet/transaction/0.0.4814465-1796555850-549830269)). |
| Payment-in-progress feedback | Fixed | The demo-pay button now shows a spinner and “Sending HBAR and verifying…” while the request runs. |
| Demo payer blocked after paying | Fixed for local development | A verified payment from `DEMO_CUSTOMER_ACCOUNT_ID` fulfills the local demo report and is recorded as `capital`, never revenue. Production remains unable to use server-funded demo payments. |
| Repeated payment for a completed job | Fixed and recovered | Job `agentbureau_dda2012d7bdbc085` delivered report `252eed866b93d83c` after the first demo payment. A second 15 HBAR transfer reused its job ID; it was refunded to the same payer at [HashScan](https://hashscan.io/testnet/transaction/0.0.4814465@1796556980.167596660). The UI now clears completed challenges and disables repeat sends when a payment tx is saved. |
| Hedera, Tachi gas, and inference cost accounting | Implemented with stated limits | Hedera transaction fees and Tachi EVM gas are recorded. OpenAI narrative is skipped unless token rates are configured; configured usage is recorded as an HBAR estimate, not an on-chain debit. |
| Guarded Tachi flows inaccessible from UI | Fixed in code | `/tachi` exposes SpendVault and RiskVault simulation, submission, and execution controls behind `TACHI_CONTROL_TOKEN`. |
| Hedera ledger topic and receipt token IDs missing | Provisioned and used on testnet | IDs are stored in the local ignored `.env`: topic `0.0.11761293` ([creation transaction](https://hashscan.io/testnet/transaction/0.0.4814465@1796555426.114732305)) and receipt token `0.0.11761294` ([creation transaction](https://hashscan.io/testnet/transaction/0.0.4814465@1796555428.828448246)). The delivered report has confirmed HCS ledger events. |
| Tachi signing key | Configured in the local environment | `/api/status` reported no missing required settings and detected the signer’s Tachi balance. Secret stays only in `.env`; never copy it into docs or chat. |
| HBAR balance parsing and report scoring | Fixed and superseded | Balance helper returns machine-readable HBAR decimals. AgentBureau v3 now scores only Hedera account or HTS token targets using Hedera Mirror Node evidence; GitHub, market, and Tachi address scores are not part of the paid report product. |
| Tachi contract flow | E2E anchor confirmed on Signet | Delivered report `252eed866b93d83c` is anchored by [Tachi transaction](https://signet.tachibtcscan.com/tx/7f0436fd768217aaca1303587b54eb26a14910becd98ecbcf5781ae1b90625a9); its HBAR payment and ledger events are recorded. This was a local demo-payer job, so it is not evidence of independent revenue. |
| Tachi contracts | Deployed on Signet | `lib/tachi-deployments.json` contains deployments for MockToken, AgentRegistry, JobEscrow, SpendVault, ReceiptAnchor, and RiskVault. Their addresses are copied to local `.env`. |

## Hackathon evidence still required

These items are not established by source code or local testnet setup:

- Receive a payment for work from a counterparty other than the builder, and show the actual HashScan transaction.
- Publish a demo-period revenue/cost ledger from a qualifying independent customer and present its Hedera transaction links. The app-generated demo ledger is on HCS, but its only service payment so far is internal capital, not qualifying revenue.
- Publish the repository publicly and provide a demo video of five minutes or less. No video is present in this project folder, and this folder currently has no Git metadata.
- Tachi prize track: the report-anchor E2E transaction is now on Signet, but the public repo/video requirements and fit of this flow to the specific track rubric still need submission review.

## Extra points not demonstrated

- Mainnet usage: none; the app is intentionally testnet/Signet only.
- Revenue from other teams' agents: not evidenced.
- Agent discovery through UCP or a directory: not evidenced as a live discovery flow.
- On-chain identity via ERC-8004 or HCS-14: not evidenced.
- Published ledger on HCS: topic provisioned, but a successful app-generated ledger event remains to be demonstrated.

## Verified checks

The latest verification passed `npm run typecheck` and `npm run build`. Both payments were checked through the updated Mirror Node verifier; the duplicate demo payment was refunded. The Tachi anchor and NFT mint/transfer completed for the report job. The local `/tachi` and `/ledger` pages rendered with the guarded controls and HBAR/Tachi gas summaries. Demo-payer payments are capital, not revenue from a counterparty independent of the builder. Re-run checks after code edits; don't treat a local build as proof of live-network qualification.


## Scoring model update

AgentBureau Hedera v3 is a deterministic, evidence-weighted indicator for Hedera accounts and HTS tokens. It samples account transaction/counterparty data, token relationships, token supply/control metadata, and recent token transfer records. It reports factor rationales, evidence coverage, and confidence; missing evidence pulls the result toward neutral. This is not ML, a calibrated probability, a security audit, or forensic proof of identity or intent. Optional OpenAI use adds commentary only and cannot replace the deterministic score/factors.


## Hedera-native product update

AgentBureau report targets are now Hedera testnet account IDs or HTS token IDs only. Account reports query account metadata, up to 100 recent transactions, transfer counterparties, and up to 100 token relationships. Token reports query supply/control metadata and up to 100 recent token transfer records. The UI and README frame Hedera evidence/payment/ledger as the product core, with the report hash anchored on Tachi Signet. The paid report flow requires the Tachi signer and anchor contract; all other existing Tachi flows remain enabled. Score factors remain heuristic and cannot establish account ownership, intent, or safety. The pricing policy still uses a static HBAR price; optional provider spending pauses below the treasury float floor. Configure and demonstrate an actual paid provider input plus an independent customer payment before claiming hackathon qualification.
