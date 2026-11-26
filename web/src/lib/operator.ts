import { createHash, timingSafeEqual } from "node:crypto";

export const OPERATOR_COOKIE = "ew_op";
export const OPERATOR_COOKIE_MAX_AGE = 365 * 24 * 60 * 60;

const KEY_SHAPE = /^[A-Za-z0-9_-]{32,128}$/;

export function operatorDigest(
  raw: string | undefined = process.env.EARWITNESS_OPERATOR_SHA256,
): Buffer | null {
  if (raw === undefined) return null;
  const hex = raw.trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(hex) ? Buffer.from(hex, "hex") : null;
}

export function isOperatorKey(key: string | null | undefined, digest: Buffer | null): boolean {
  if (digest === null || key == null || !KEY_SHAPE.test(key)) return false;
  return timingSafeEqual(createHash("sha256").update(key).digest(), digest);
}

export function cookieValue(header: string | null, name: string): string | null {
  if (header === null) return null;
  for (const pair of header.split(";")) {
    const i = pair.indexOf("=");
    if (i > 0 && pair.slice(0, i).trim() === name) return pair.slice(i + 1).trim();
  }
  return null;
}

export function operatorCookie(key: string): string {
  return `${OPERATOR_COOKIE}=${key}; Path=/; Max-Age=${OPERATOR_COOKIE_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
}
