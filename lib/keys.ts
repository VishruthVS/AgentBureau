import { PrivateKey } from "@hiero-ledger/sdk";

/**
 * Parse a Hedera private key without the deprecated `PrivateKey.fromString()`.
 *
 * Accepted forms (with or without a `0x` prefix):
 * - DER-encoded key (portal "DER Encoded Private Key"); the algorithm is
 *   detected from the ASN.1 wrapper, so ECDSA and ED25519 both work.
 * - Raw hex ECDSA key (portal "HEX Encoded Private Key").
 *
 * A raw 32-byte ED25519 seed is indistinguishable from a raw ECDSA scalar at
 * the byte level. Raw hex therefore defaults to ECDSA. ED25519 accounts must
 * use the DER form, which carries the algorithm.
 */
export function parseHederaPrivateKey(value: string): PrivateKey {
  const text = value.trim().replace(/^0x/i, "");
  if (!text) throw new Error("Hedera private key is empty");

  // Raw keys are exactly 32 bytes (64 hex chars). DER keys are longer and
  // start with the ASN.1 SEQUENCE tag 0x30.
  if (/^30[0-9a-f]+$/i.test(text) && text.length > 64) {
    return PrivateKey.fromStringDer(text);
  }

  try {
    return PrivateKey.fromStringECDSA(text);
  } catch (ecdsaError) {
    try {
      return PrivateKey.fromStringED25519(text);
    } catch {
      throw new Error(
        `Could not parse the Hedera private key as ECDSA or ED25519. ` +
          `Use the portal's HEX key for an ECDSA account or its DER key for an ED25519 account. ` +
          `(${ecdsaError instanceof Error ? ecdsaError.message : String(ecdsaError)})`,
      );
    }
  }
}
