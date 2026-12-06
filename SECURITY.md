# Security note

AgenticMarket is a hackathon demo on **Hedera testnet** and **Tachi Signet**. No mainnet deployment is included. Test HBAR and test USDC have no monetary value.

## Key custody

- The agent hot wallet holds only a small testnet float.
- Private keys live in `agenticmarket/.env` (git-ignored). Never commit `.env`, `data/` or generated deployment files with secrets.
- In production, use a secret manager or HSM, separate cold treasury, and role-scoped hot keys.
- The Tachi key signs EVM transactions and owns VTXOs. Treat it as a spending key, not an identity key. For a key derived from a `tb1p…` wallet, use the BIP-86 tweaked output private key required by the [Tachi EVM guide](https://docs.tachibtc.com/evm/).

## Spending controls

- Operator Tachi controls require `TACHI_CONTROL_TOKEN`; the UI keeps the bearer token in memory. Execution is an explicit checkbox after simulation.

- `SpendVault` enforces an allowlist, per-transaction cap, daily cap, cooldown and vault balance.
- `RiskVault` enforces a target allowlist, per-position cap and drawdown guard before any transfer.
- `JobEscrow` releases funds only to the designated provider after the designated evaluator approves, or refunds the client after the deadline.
- The UI simulates `eth_call` first, so a rejected spend is deterministic and costs no gas.
- Paid flows validate the server-side price, payee, memo and verified on-chain payment; a tampered 402 challenge is rejected, and valid paid jobs remain recoverable after the quote UI expires.
- A Hedera payment tx id can be claimed by only one job, which blocks replay and double-counted revenue.
- Optional data-provider and subcontractor transfers pause when the agent balance falls below `MIN_FLOAT_HBAR`. The policy logs a decision; it does not automatically raise prices or buy premium data.

## Trusted services

- Hedera Mirror Node (`testnet.mirrornode.hedera.com`) for payment and topic verification.
- Tachi Signet RPC (`rpc-signet.tachibtc.com`) for EVM reads, writes and receipts.
- CoinGecko and Binance for public market data.
- Optional OpenAI-compatible endpoint for report narrative.
- The local-only demo customer account and the off-chain cross-chain relayer. Production demo-payer endpoints are disabled; external payers submit their own transaction IDs.

## Known limitations

- Test assets only; no real value.
- Tachi has no native BTC inside contracts, so all balances are test ERC-20.
- The escrow client falls back to the agent key when `TACHI_CLIENT_PRIVATE_KEY` is absent. Set a separate test customer key before presenting escrow as external revenue.
- The report/signal logic is deterministic and evidence-based, but an LLM narrative can still be wrong.
- Payment verification trusts the Mirror Node and the memo convention; it does not implement a full x402 facilitator.
- No formal audit, fuzzing or invariant testing is included.

## Reporting

This is a testnet demo. Do not use it to custody real funds. If you find a bug, open an issue in the repository rather than sending funds.
