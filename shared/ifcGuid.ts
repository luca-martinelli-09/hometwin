import { createHash } from "node:crypto";

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";

/** 22-character IFC GlobalId. The same element code always gives the same one. */
export function ifcGuid(code: string): string {
  const bytes = createHash("sha1").update(`casa:${code}`).digest().subarray(0, 16);
  // RFC 9562 version 5 and variant bits, so the id is also a valid UUID
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  let n = BigInt(`0x${bytes.toString("hex")}`),
    out = "";
  for (let i = 0; i < 22; i++) {
    out = DIGITS[Number(n & 63n)]! + out;
    n >>= 6n;
  }
  return out;
}
