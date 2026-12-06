# AgentBureau

AgentBureau is a Hedera-native account and token due-diligence service. A customer chooses a Hedera testnet account or HTS token ID; the agent reads Mirror Node account metadata, a bounded recent transaction sample, token relationships, supply policy, control keys, and recent token transfers. It sells an evidence-backed report for HBAR, records revenue, costs, and decisions on HCS, and issues an HTS receipt NFT. Tachi Signet anchors every completed report hash as its cross-chain proof layer; the report's data and economic core remain Hedera-native.

## Configuration

Copy `.env.example` to `.env` and fill in credentials for the networks and services you use. Keep `.env` private and never put server-side secrets in `NEXT_PUBLIC_*` variables. Hedera and Tachi keys identify the service agent; customers connect their own wallet separately through HashPack.

Core paid-report configuration:

- `HEDERA_NETWORK=testnet`, `HEDERA_ACCOUNT_ID`, and `HEDERA_PRIVATE_KEY` identify and authorize the agent's Hedera account. Fund it with testnet HBAR for HCS messages, HTS receipt minting, and transaction fees.
- `HCS_TOPIC_ID` is the topic used for the public business ledger.
- `HTS_RECEIPT_TOKEN_ID` is the receipt NFT collection. The agent account must have the required mint authority.
- `TACHI_RPC_URL=https://rpc-signet.tachibtc.com`, `TACHI_PRIVATE_KEY`, and `TACHI_RECEIPT_ANCHOR_ADDRESS` configure the Tachi Signet report-hash anchor.
- `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` is the public Reown Cloud project ID used by HashPack WalletConnect. It is a browser-visible identifier, not a private key.
- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` enable shared durable storage and payment replay protection. Use a separate `UPSTASH_REDIS_PREFIX` per environment; defaults are `agentbureau:dev:` locally and `agentbureau:prod:` on Vercel.

Optional configuration includes `NEXT_PUBLIC_APP_URL` and `AGENT_DOMAIN` for a stable Agent Card identity; `TACHI_CONTROL_TOKEN` for operator-only Tachi controls; `DATA_PROVIDER_ACCOUNT_ID` and `SUBCONTRACTOR_ACCOUNT_ID` for configured service-cost destinations; `BUILDER_ACCOUNT_IDS` to exclude builder wallets from qualifying revenue; and `OPENAI_API_KEY` plus both `OPENAI_*_HBAR_PER_1K_TOKENS` rates for optional, costed report commentary. `/api/status` reports configuration and storage health without exposing credentials.

The optional `DEMO_CUSTOMER_ACCOUNT_ID` and `DEMO_CUSTOMER_PRIVATE_KEY` are for local development only. Demo-payer routes are disabled in production and those payments are classified as capital, not customer revenue. Production customers pay from their own Hedera account.

### Tachi Signet proof layer

`TACHI_PRIVATE_KEY` is the signer key for the report's Tachi Signet anchor. It is the local secret for the signer that controls the app's Tachi EVM address. Tachi does not provide a key that can be recovered from the deployed contract address. Use a key you control and store the 32-byte hex secret only in `.env` or a server-side secret store; never paste it into chat or commit it. The signer must also own spendable Signet VTXOs for gas. If using a `tb1p…` wallet key, the Tachi EVM guide requires the BIP-86 tweaked output private key. See the [Tachi EVM setup guide](https://docs.tachibtc.com/evm/).

The paid report flow requires Hedera for account/token evidence, HBAR payment, HCS ledger events, and HTS receipt issuance; it also requires Tachi Signet to anchor the report hash. The other Tachi contract flows remain available on `/tachi`. See [FINDINGS.md](FINDINGS.md) for current qualification evidence and open items.

`TACHI_RPC_URL`, `TACHI_PRIVATE_KEY`, and `TACHI_RECEIPT_ANCHOR_ADDRESS` configure the required report anchor. `TACHI_CONTROL_TOKEN` protects the operator-only Tachi guarded flows page; set a long random secret. `DATA_PROVIDER_ACCOUNT_ID` and `SUBCONTRACTOR_ACCOUNT_ID` are optional testnet destinations for direct service costs; they are only transferred to when configured. Set `BUILDER_ACCOUNT_IDS` to exclude known builder wallets from recognized revenue. `OPENAI_API_KEY` optionally adds an LLM narrative; the deterministic report works without it. LLM enrichment runs only when both `OPENAI_INPUT_HBAR_PER_1K_TOKENS` and `OPENAI_OUTPUT_HBAR_PER_1K_TOKENS` are configured. These rates must be converted from the selected model's actual API price, and the usage-based HBAR amount is recorded as an estimated cost (not an on-chain transfer). Hedera transaction fees and Tachi Signet gas fees are separately recorded when usage succeeds. `PRICE_AGENTBUREAU_TINYBAR` defaults to `1500000000` (15 HBAR). `/api/status` reports the selected backend and verifies the Upstash connection without exposing credentials.

When the agent balance falls below `MIN_FLOAT_HBAR`, optional provider transfers pause. The report price is static; balance policy does not raise it automatically. The Hedera agent account needs testnet HBAR for HCS messages and HTS minting, and its public key must control the receipt token supply key. `TACHI_PRIVATE_KEY` must have spendable Tachi Signet VTXOs. The `ReceiptAnchor` contract is already deployed; this folder includes its ABI/artifact snapshot, but does not deploy contracts on Vercel. Tachi anchoring is part of successful report delivery. Use testnet only.

## Tachi signer setup

`TACHI_PRIVATE_KEY` is not obtained from the deployed contract address or explorer. Create a dedicated Signet wallet locally (or use a key you control) and configure its signer key locally. Tachi's self-custody wallet generates and stores wallet keys on device; Tachi cannot recover them for you. This app expects a 32-byte hexadecimal secp256k1 key in `TACHI_PRIVATE_KEY`. The key must own spendable Tachi Signet VTXOs before EVM calls can pay gas. For a key from a `tb1p…` wallet, use the BIP-86 tweaked output private key, as required by the [Tachi EVM docs](https://docs.tachibtc.com/evm/). See Tachi's [wallet key custody policy](https://www.tachibtc.com/privacy).

Never paste a seed phrase or private key into chat, source control, or a client-side variable. Put the key only in the ignored local `.env` or a server-side secret manager. After setting it, restart the app so the server loads the new value. Current setup findings are tracked in [FINDINGS.md](FINDINGS.md).

## Local development

```sh
cp .env.example .env
# fill the required values
npm install
npm run dev
```

Local development uses the JSON store when Upstash credentials are absent. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to use Upstash Redis locally. Production deployments should use durable Redis storage; `/api/status` reports whether the configured backend is reachable. Keep separate `UPSTASH_REDIS_PREFIX` values for local and production data.

## Using the app

1. Open `/` and select **Connect HashPack**. Choose a Hedera **testnet** account; its account ID fills the target field. You can also enter any Hedera testnet account ID or HTS token ID in `0.0.x` format.
2. Select **Get x402 payment request**. The HTTP 402 challenge shows the exact HBAR amount, treasury account, unique memo, job ID, and expiry. It is bound to the report request.
3. Select **Pay** to approve the exact HBAR transfer in HashPack. The wallet transaction includes the challenge memo. The app submits the returned transaction ID to the server, which checks payer, recipient, amount, memo, network, and confirmation using the Hedera Mirror Node. If you paid from another wallet, use the payment verification option and provide that transaction ID.
4. Once confirmed, the service gathers Mirror Node evidence, creates the report, publishes ledger events to HCS, anchors the report hash on Tachi Signet, and attempts to mint an HTS receipt NFT. The report links to the payment, Tachi transaction, and receipt when available. `/ledger` displays business events; `/tachi` contains the guarded Tachi contract flows.

Hedera confirmation and network calls can take time. Retry pending verification with the same transaction ID; do not send another payment for the same challenge.


## Hedera evidence and scoring

Reports accept only Hedera testnet account IDs or HTS token IDs in `0.0.x` form. For accounts, the report uses Mirror Node account metadata, up to 100 recent transactions, HBAR and HTS transfer counterparties, and up to 100 token relationships. For tokens, it uses Mirror Node token metadata, supply cap, treasury, control keys, pause/freeze state, and up to 100 recent transfer records. The report links the assessed entity to HashScan.

The indicator is a deterministic, hand-weighted heuristic (AgentBureau Hedera v3), not machine learning or a calibrated probability. It reports factor scores, rationales, evidence coverage, and confidence; unavailable evidence is unscored and pulls the result toward neutral. The account transaction sample is bounded, and key hierarchy, signer independence, beneficial ownership, and transaction intent are not inferred. Transfer count or counterparty diversity alone does not establish legitimacy or wrongdoing. The optional OpenAI call only writes commentary; the deterministic score and factor breakdown remain authoritative. Low-confidence evidence is denied by the guarded risk flow pending manual review.

## Economic model

Customers pay the agent in HBAR using a transaction-bound 402 challenge. The agent publishes ledger events to HCS, pays configured data-provider or subcontractor accounts from its own Hedera account when balance policy allows, and accounts for Hedera fees and optional inference usage. Configure a real provider destination and cost amount to demonstrate an actual paid input; Mirror Node reads are public read-only queries and should not be counted as a paid input. The agent pauses optional provider spending below `MIN_FLOAT_HBAR`; its report price is currently static. Demo-payer transfers are capital, never qualifying customer revenue. Use an independent customer payment for hackathon evidence.
