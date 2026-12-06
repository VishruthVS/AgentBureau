/**
 * NextResponse.json uses JSON.stringify, which throws on bigint. Contract reads
 * return bigints, so convert them to decimal strings at the API boundary.
 */
export function jsonSafe<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, item) => (typeof item === "bigint" ? item.toString() : item)),
  ) as T;
}
