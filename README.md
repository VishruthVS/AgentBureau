# AgentBureau

AgentBureau is a Hedera-native account and token due-diligence service. A customer submits a Hedera testnet account or HTS token ID; the agent reads Mirror Node account metadata, a bounded recent transaction sample, token relationships, supply policy, control keys, and recent token transfers. It sells an evidence-backed report for HBAR, records revenue, costs, and decisions on HCS, and issues an HTS receipt NFT. Tachi Signet anchors every completed report hash as its cross-chain proof layer; the report's data and economic core remain Hedera-native.

## Deploy to Vercel

1. Create a Git repository from this folder and import it into Vercel. Use this folder as the project root and the default Next.js build settings.
2. Create an Upstash Redis database and copy its REST URL and token from the database details. Production uses Redis for durable report storage and replay protection.
3. Add the required environment variables below in Vercel Project Settings → Environment Variables. Do not put private keys in `NEXT_PUBLIC_*` variables.
4. Deploy and open `/`. `/ledger` shows AgentBureau business events; HCS remains the public on-chain record.

### Required Vercel variables

- `HEDERA_NETWORK=testnet`
- `HEDERA_ACCOUNT_ID`
- `HEDERA_PRIVATE_KEY`
- `HCS_TOPIC_ID`
- `HTS_RECEIPT_TOKEN_ID`
- `TACHI_RPC_URL=https://rpc-signet.tachibtc.com`
- `TACHI_PRIVATE_KEY`
- `TACHI_RECEIPT_ANCHOR_ADDRESS`
- `UPSTASH_REDIS_REST_URL`
- `UPSTASH_REDIS_REST_TOKEN`
- `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` (Reown Cloud project ID for HashPack WalletConnect)

Set `NEXT_PUBLIC_APP_URL=https://<your-vercel-domain>` and `AGENT_DOMAIN=<your-vercel-domain-without-https>` after the first Vercel deploy if you want a stable public Agent Card identity. Vercel hostnames are detected automatically when these are blank.

`DEMO_CUSTOMER_ACCOUNT_ID` and `DEMO_CUSTOMER_PRIVATE_KEY` are for local development only. Demo-payer endpoints are disabled in production; customers must pay from their own Hedera account and submit the transaction ID.

### Tachi Signet proof layer

`TACHI_PRIVATE_KEY` is the signer key for the report's Tachi Signet anchor. It is the local secret for the signer that controls the app's Tachi EVM address. Tachi does not provide a key that can be recovered from the deployed contract address. Use a key from your own Tachi/Bitcoin wallet or generate a fresh key locally with a secure wallet tool; store the 32-byte hex secret only in `.env` and never paste it into chat or commit it. The signer must also own spendable Signet VTXOs for gas. If using a `tb1p…` wallet key, the Tachi EVM guide requires the BIP-86 tweaked output private key. See the [Tachi EVM setup guide](https://docs.tachibtc.com/evm/).

The paid report flow requires Hedera for account/token evidence, HBAR payment, HCS ledger events, and HTS receipt issuance; it also requires Tachi Signet to anchor the report hash. The other Tachi contract flows remain available on `/tachi`. See [FINDINGS.md](FINDINGS.md) for current qualification evidence and open items.

`TACHI_RPC_URL`, `TACHI_PRIVATE_KEY`, and `TACHI_RECEIPT_ANCHOR_ADDRESS` configure the required report anchor. `TACHI_CONTROL_TOKEN` protects the operator-only Tachi guarded flows page; set a long random secret. `DATA_PROVIDER_ACCOUNT_ID` and `SUBCONTRACTOR_ACCOUNT_ID` are optional testnet destinations for direct service costs; they are only transferred to when configured. Set `BUILDER_ACCOUNT_IDS` to exclude known builder wallets from recognized revenue. `OPENAI_API_KEY` optionally adds an LLM narrative; the deterministic report works without it. LLM enrichment runs only when both `OPENAI_INPUT_HBAR_PER_1K_TOKENS` and `OPENAI_OUTPUT_HBAR_PER_1K_TOKENS` are configured. These rates must be converted from the selected model's actual API price, and the usage-based HBAR amount is recorded as an estimated cost (not an on-chain transfer). Hedera transaction fees and Tachi Signet gas fees are separately recorded when usage succeeds. `PRICE_AGENTBUREAU_TINYBAR` defaults to `1500000000` (15 HBAR). `UPSTASH_REDIS_PREFIX` defaults to `agentbureau:dev:` locally and `agentbureau:prod:` on Vercel. Keep separate prefixes for local and production deployments. `/api/status` reports the selected backend and verifies the Upstash connection without exposing credentials.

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

Local development uses the JSON store when Upstash credentials are absent. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to switch local storage to your Upstash database. Vercel requires Upstash Redis; `/api/status` reports whether the configured backend is reachable. Use `agentbureau:dev:` locally and `agentbureau:prod:` in Vercel to keep data isolated.


## Hedera evidence and scoring

Reports accept only Hedera testnet account IDs or HTS token IDs in `0.0.x` form. For accounts, the report uses Mirror Node account metadata, up to 100 recent transactions, HBAR and HTS transfer counterparties, and up to 100 token relationships. For tokens, it uses Mirror Node token metadata, supply cap, treasury, control keys, pause/freeze state, and up to 100 recent transfer records. The report links the assessed entity to HashScan.

The indicator is a deterministic, hand-weighted heuristic (AgentBureau Hedera v3), not machine learning or a calibrated probability. It reports factor scores, rationales, evidence coverage, and confidence; unavailable evidence is unscored and pulls the result toward neutral. The account transaction sample is bounded, and key hierarchy, signer independence, beneficial ownership, and transaction intent are not inferred. Transfer count or counterparty diversity alone does not establish legitimacy or wrongdoing. The optional OpenAI call only writes commentary; the deterministic score and factor breakdown remain authoritative. Low-confidence evidence is denied by the guarded risk flow pending manual review.

## Economic model

Customers pay the agent in HBAR using a transaction-bound 402 challenge. The agent publishes ledger events to HCS, pays configured data-provider or subcontractor accounts from its own Hedera account when balance policy allows, and accounts for Hedera fees and optional inference usage. Configure a real provider destination and cost amount to demonstrate an actual paid input; Mirror Node reads are public read-only queries and should not be counted as a paid input. The agent pauses optional provider spending below `MIN_FLOAT_HBAR`; its report price is currently static. Demo-payer transfers are capital, never qualifying customer revenue. Use an independent customer payment for hackathon evidence.
