/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * HMAC-SHA256 request signing & constant-time verification for
 * Control-Plane (`provision-institution`) -> Provisioning Worker dispatches.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export class HmacAuthError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 401) {
    super(message);
    this.name = "HmacAuthError";
    this.statusCode = statusCode;
  }
}

export function signWorkerRequest(
  secret: string,
  timestampSec: number,
  rawBody: string,
): string {
  const digest = createHmac("sha256", secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest("hex");
  return `sha256=${digest}`;
}

export function verifyWorkerSignature(params: {
  rawBody: string;
  timestampHeader: string | undefined;
  signatureHeader: string | undefined;
  signingSecret: string;
  maxSkewSeconds?: number;
  nowMs?: number;
}): void {
  const {
    rawBody,
    timestampHeader,
    signatureHeader,
    signingSecret,
    maxSkewSeconds = 120,
    nowMs = Date.now(),
  } = params;

  if (!timestampHeader || !signatureHeader) {
    throw new HmacAuthError("Missing HMAC authentication headers", 401);
  }

  const ts = Number(timestampHeader);
  if (!Number.isInteger(ts) || ts <= 0) {
    throw new HmacAuthError("Invalid HMAC timestamp header", 401);
  }

  const nowSec = Math.floor(nowMs / 1000);
  if (Math.abs(nowSec - ts) > maxSkewSeconds) {
    throw new HmacAuthError("HMAC signature timestamp expired", 401);
  }

  const providedHex = signatureHeader.startsWith("sha256=")
    ? signatureHeader.slice(7).trim().toLowerCase()
    : "";
  if (!/^[0-9a-f]{64}$/.test(providedHex)) {
    throw new HmacAuthError("Malformed HMAC signature header", 401);
  }

  const expectedHex = createHmac("sha256", signingSecret)
    .update(`${ts}.${rawBody}`)
    .digest("hex");

  const a = Buffer.from(providedHex, "hex");
  const b = Buffer.from(expectedHex, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new HmacAuthError("HMAC signature mismatch", 401);
  }

  // Also check embedded JSON expiration if present
  try {
    const parsed = JSON.parse(rawBody) as { exp?: unknown };
    if (typeof parsed.exp === "number" && parsed.exp < nowSec) {
      throw new HmacAuthError("Dispatch payload expired", 401);
    }
  } catch (err) {
    if (err instanceof HmacAuthError) throw err;
    throw new HmacAuthError("Invalid dispatch JSON body", 400);
  }
}
