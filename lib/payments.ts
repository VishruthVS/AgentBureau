import { requireEnv, tinybarToHbar } from "./env";
import { parseHederaPrivateKey } from "./keys";
import { agentAccountId, transferHbar, verifyPayment } from "./hedera";
import { newId } from "./store";

export interface PaymentChallenge {
  network: "hedera:testnet";
  scheme: "hedera-exact";
  payTo: string;
  amountTinybar: string;
  amountHbar: string;
  memo: string;
  jobId: string;
  expiresAt: string;
  instructions: string;
}

export const PAID_IDEAS = ["agentbureau", "signalfoundry"] as const;

/** Server-side price for a paid idea. Never trust the client-provided amount. */
export function priceTinybarFor(idea: string): bigint {
  switch (idea) {
    case "agentbureau":
      return BigInt(process.env.PRICE_AGENTBUREAU_TINYBAR ?? "1500000000");
    case "signalfoundry":
      return BigInt(process.env.PRICE_SIGNAL_TINYBAR ?? "100000000");
    case "agentshield":
      return BigInt(process.env.PRICE_AGENTSHIELD_TINYBAR ?? "50000000");
    default:
      throw new Error(`No paid price configured for idea: ${idea}`);
  }
}

export function createChallenge(idea: string, amountTinybar: bigint, jobId = newId(idea)): PaymentChallenge {
  return {
    network: "hedera:testnet",
    scheme: "hedera-exact",
    payTo: agentAccountId(),
    amountTinybar: amountTinybar.toString(),
    amountHbar: tinybarToHbar(amountTinybar),
    memo: `am:${idea}:${jobId}`,
    jobId,
    expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    instructions:
      "Pay the exact HBAR amount to payTo with the exact memo, then retry with header x-payment-tx-id. The demo UI uses /api/pay with DEMO_CUSTOMER_*.",
  };
}

export async function payWithDemoCustomer(memo: string, amountTinybar: bigint) {
  const fromId = requireEnv("DEMO_CUSTOMER_ACCOUNT_ID");
  if (fromId === agentAccountId()) {
    throw new Error("DEMO_CUSTOMER_ACCOUNT_ID must be a separate Hedera testnet account from HEDERA_ACCOUNT_ID.");
  }
  const fromKey = parseHederaPrivateKey(requireEnv("DEMO_CUSTOMER_PRIVATE_KEY"));
  return transferHbar({
    fromId,
    fromKey,
    toId: agentAccountId(),
    amountTinybar,
    memo,
  });
}

/**
 * Rebuild the challenge fields the server expects and reject a client-supplied
 * challenge that has been tampered with. This prevents a caller from paying 1
 * tinybar and asking the server to verify against its own cheap amount.
 */
export function validateChallenge(idea: string, amountTinybar: bigint, challenge: PaymentChallenge): PaymentChallenge {
  if (challenge.network !== "hedera:testnet" || challenge.scheme !== "hedera-exact") {
    throw new Error("Unsupported payment challenge network or scheme");
  }
  if (challenge.payTo !== agentAccountId()) {
    throw new Error("Payment challenge payee does not match this agent account");
  }
  let amount: bigint;
  try {
    amount = BigInt(challenge.amountTinybar);
  } catch {
    throw new Error("Payment challenge amount is not an integer");
  }
  if (amount !== amountTinybar) {
    throw new Error(`Payment amount mismatch: expected ${amountTinybar.toString()} tinybar`);
  }
  if (!challenge.jobId || challenge.memo !== `am:${idea}:${challenge.jobId}`) {
    throw new Error("Payment memo does not match the challenge");
  }
  // A valid on-chain payment remains recoverable after the quote's UI expiry.
  // Price, payee, amount, memo and network are still checked here, and the
  // transaction itself is verified against Mirror Node before fulfillment.
  return challenge;
}

export async function verifyChallenge(challenge: PaymentChallenge, txId?: string) {
  return verifyPayment({
    memo: challenge.memo,
    minTinybar: BigInt(challenge.amountTinybar),
    txId,
    maxAgeMs: 30 * 60 * 1000,
  });
}

export async function payAndVerify(idea: string, amountTinybar: bigint, jobId?: string) {
  const challenge = createChallenge(idea, amountTinybar, jobId);
  const payment = await payWithDemoCustomer(challenge.memo, amountTinybar);
  const proof = await verifyChallenge(challenge, payment.txId);
  return { challenge, payment, proof };
}
