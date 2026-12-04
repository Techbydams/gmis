// ============================================================
// GMIS — Biometric attendance bridge (Phase 6, migration 0011)
// Path: supabase/functions/ingest-biometric-attendance/index.ts
// Deployed on the Platform Master Project, like verify-payment.
//
// A school's reader/bridge POSTs ONE event:
//   POST /ingest-biometric-attendance?org=<slug>
//   x-gmis-device:    <device_id>            (from register_biometric_device)
//   x-gmis-timestamp: <unix seconds>
//   x-gmis-signature: hex(HMAC_SHA256(secret, timestamp + "." + rawBody))
//   body: {"hardware_user_ref":"1042","event_at":"2026-12-04T07:41:00Z"}
//
// Rules: bad/missing signature → 401; timestamp older/newer than 5 min → 401;
// unknown org or device → 404; unmapped user → 404. Only an opaque user
// reference is accepted: fingerprint images or templates are never sent or
// stored. Attendance is written by ingest_biometric_event() (service role).
// ============================================================

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const MAX_SKEW_SECONDS = 300;
const MAX_BODY_BYTES = 2048;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF_RE = /^[A-Za-z0-9._-]{1,64}$/;

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const masterUrl = Deno.env.get("PLATFORM_SUPABASE_URL") || Deno.env.get("SUPABASE_URL");
  const masterKey = Deno.env.get("PLATFORM_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!masterUrl || !masterKey) return json(500, { error: "Missing platform configuration" });

  const rawBody = await req.text();
  if (rawBody.length > MAX_BODY_BYTES) return json(413, { error: "Payload too large" });

  const orgSlug = (new URL(req.url).searchParams.get("org") || "").trim().toLowerCase();
  const deviceId = (req.headers.get("x-gmis-device") || "").trim();
  const tsHeader = (req.headers.get("x-gmis-timestamp") || "").trim();
  const signature = (req.headers.get("x-gmis-signature") || "").trim().toLowerCase();

  if (!orgSlug || !UUID_RE.test(deviceId) || !/^\d{9,11}$/.test(tsHeader) || !/^[0-9a-f]{64}$/.test(signature)) {
    return json(401, { error: "Missing or malformed authentication headers" });
  }
  const skew = Math.abs(Date.now() / 1000 - Number(tsHeader));
  if (skew > MAX_SKEW_SECONDS) return json(401, { error: "Stale or future timestamp" });

  // ── Resolve tenant (server-side mapping only) ──
  const masterDb = createClient(masterUrl, masterKey, { auth: { persistSession: false } });
  const { data: org } = await masterDb.from("organizations")
    .select("slug, status, supabase_url, supabase_service_key, vault_service_key_id").eq("slug", orgSlug).maybeSingle();
  if (!org || org.status !== "approved" || !org.supabase_url) return json(404, { error: "Organization not found" });

  let tenantKey = (org as any).supabase_service_key as string | null;
  if (!tenantKey && (org as any).vault_service_key_id) {
    const { data: s } = await masterDb.rpc("read_vault_secret", { p_secret_id: (org as any).vault_service_key_id });
    tenantKey = typeof s === "string" ? s : null;
  }
  if (!tenantKey) return json(500, { error: "Tenant credentials are not configured" });
  const tenant = createClient(org.supabase_url, tenantKey, { auth: { persistSession: false } });

  // ── Verify the device signature ──
  const { data: secretRow } = await tenant.from("biometric_device_secrets").select("hmac_secret").eq("device_id", deviceId).maybeSingle();
  if (!secretRow?.hmac_secret) return json(404, { error: "Device not registered" });
  const expected = await hmacSha256Hex(secretRow.hmac_secret, `${tsHeader}.${rawBody}`);
  if (!timingSafeEqualHex(expected, signature)) return json(401, { error: "Invalid signature" });

  // ── Validate the event ──
  let body: Record<string, unknown>;
  try { body = JSON.parse(rawBody); } catch { return json(400, { error: "Invalid JSON" }); }
  const ref = String(body.hardware_user_ref ?? "");
  const eventAt = new Date(String(body.event_at ?? ""));
  if (!REF_RE.test(ref)) return json(400, { error: "hardware_user_ref must be an opaque id (no biometric data)" });
  if (Number.isNaN(eventAt.getTime()) || Math.abs(Date.now() - eventAt.getTime()) > 12 * 3600 * 1000) {
    return json(400, { error: "event_at must be an ISO time within 12 hours" });
  }

  const { data, error } = await tenant.rpc("ingest_biometric_event", {
    p_device_id: deviceId, p_hardware_user_ref: ref, p_event_at: eventAt.toISOString(),
  });
  if (error) return json(500, { error: "Could not record the event" });
  const outcome = (data as { outcome?: string })?.outcome ?? "unknown";
  if (outcome === "unmapped") return json(404, { error: "User reference is not enrolled", outcome });
  if (outcome === "inactive_device") return json(404, { error: "Device is disabled", outcome });
  return json(200, { ok: true, outcome });
});
