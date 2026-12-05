/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import test from "node:test";
import assert from "node:assert/strict";
import { keyClaims, testSchoolConnection, type SchoolSecrets } from "./probe.ts";

const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const jwt = (claims: Record<string, unknown>) => `eyJ${b64({ alg: "HS256" }).slice(3)}.${b64(claims)}.SIGNATURE-SECRET`;

const REF = "abcdefghij1234567890";
const base: SchoolSecrets = {
  supabase_url: `https://${REF}.supabase.co`,
  project_ref: REF,
  anon_key: jwt({ role: "anon", ref: REF }),
  service_role_key: jwt({ role: "service_role", ref: REF }),
  db_url: `postgresql://postgres.${REF}:DB-PASSWORD-SECRET@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`,
};

function io(over: { health?: number; settings?: number; admin?: number; db?: "ok" | "auth" | "timeout" | "unreachable" | "other"; throwOn?: string } = {}) {
  return {
    fetchImpl: (async (url: string) => {
      if (over.throwOn && String(url).includes(over.throwOn)) throw new TypeError("fetch failed");
      if (String(url).includes("/auth/v1/health")) return new Response("{}", { status: over.health ?? 200 });
      if (String(url).includes("/auth/v1/settings")) return new Response("{}", { status: over.settings ?? 200 });
      return new Response("{}", { status: over.admin ?? 200 });
    }) as unknown as typeof fetch,
    dbProbe: async () => over.db ?? "ok",
  };
}

test("all checks pass for a healthy project", async () => {
  const r = await testSchoolConnection(base, io());
  assert.equal(r.ok, true);
  assert.deepEqual(r.checks.map((c) => c.name), ["project_url", "anon_key", "service_role_key", "database"]);
});

test("a wrong service-role key and a database login failure are reported separately", async () => {
  const r = await testSchoolConnection(base, io({ admin: 401, db: "auth" }));
  assert.equal(r.ok, false);
  assert.equal(r.checks.find((c) => c.name === "service_role_key")?.ok, false);
  assert.equal(r.checks.find((c) => c.name === "database")?.ok, false);
  assert.equal(r.checks.find((c) => c.name === "anon_key")?.ok, true);
});

test("pasting the anon key as the service-role key (or another project's key) is caught without a network call", async () => {
  let calls = 0;
  const counting = io();
  const spy = { ...counting, fetchImpl: (async (u: string, i: RequestInit) => { if (String(u).includes("/admin/")) calls++; return (counting.fetchImpl as any)(u, i); }) as unknown as typeof fetch };
  let r = await testSchoolConnection({ ...base, service_role_key: base.anon_key }, spy);
  assert.equal(r.checks[2].ok, false);
  assert.equal(calls, 0);
  r = await testSchoolConnection({ ...base, anon_key: jwt({ role: "anon", ref: "otherprojectref000000" }) }, io());
  assert.equal(r.checks[1].ok, false);
});

test("database string problems are named without echoing the string", async () => {
  const txPooler = await testSchoolConnection({ ...base, db_url: base.db_url.replace(":5432", ":6543") }, io());
  assert.match(txPooler.checks[3].message, /Session pooler/);
  const wrongUser = await testSchoolConnection({ ...base, db_url: base.db_url.replace(`postgres.${REF}`, "postgres") }, io());
  assert.match(wrongUser.checks[3].message, /does not belong to this project/);
  const notSupabase = await testSchoolConnection({ ...base, db_url: "postgresql://u:p@evil.example.com:5432/postgres" }, io());
  assert.match(notSupabase.checks[3].message, /not a Supabase host/);
});

test("unreachable project and timeouts give clear messages", async () => {
  const r = await testSchoolConnection(base, io({ throwOn: "/auth/v1/health", health: 200 }));
  assert.match(r.checks[0].message, /Could not reach/);
  const paused = await testSchoolConnection(base, io({ health: 404 }));
  assert.match(paused.checks[0].message, /HTTP 404/);
});

test("no secret ever appears in the result", async () => {
  for (const o of [io(), io({ admin: 403, db: "other" }), io({ throwOn: "/auth/v1", db: "unreachable" })]) {
    const text = JSON.stringify(await testSchoolConnection(base, o));
    for (const secret of ["DB-PASSWORD-SECRET", "SIGNATURE-SECRET", base.anon_key, base.service_role_key, base.db_url, "pooler.supabase.com"]) {
      assert.ok(!text.includes(secret), "leaked a secret");
    }
  }
});

test("keyClaims reads JWT keys and ignores opaque keys", () => {
  assert.equal(keyClaims("sb_secret_abc"), null);
  assert.equal(keyClaims(base.anon_key)?.role, "anon");
});
