export const TOKEN_DECIMALS = 6;
export const TOKEN_SCALE = 10n ** BigInt(TOKEN_DECIMALS);

/** Parse a human token amount ("100", "12.5") into 6-decimal base units. */
export function parseToken(value: string | number): bigint {
  const text = String(value).trim();
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`Invalid token amount: ${value}`);
  const [whole, fraction = ""] = text.split(".");
  const padded = (fraction + "0".repeat(TOKEN_DECIMALS)).slice(0, TOKEN_DECIMALS);
  return BigInt(whole) * TOKEN_SCALE + BigInt(padded || "0");
}

/** Format 6-decimal base units as a human token amount. */
export function formatToken(value: bigint | number | string): string {
  const base = typeof value === "bigint" ? value : BigInt(value);
  const whole = base / TOKEN_SCALE;
  const fraction = (base % TOKEN_SCALE).toString().padStart(TOKEN_DECIMALS, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : `${whole}`;
}
