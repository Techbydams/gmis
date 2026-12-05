import test from "node:test";
import assert from "node:assert/strict";
import { deriveShortName, schoolSlugFromHost } from "./schoolIdentity.ts";
test("short names", () => {
  assert.equal(deriveShortName("ESTAM University"), "ESTAM");
  assert.equal(deriveShortName("Lagos State Polytechnic"), "LAGOS STATE");
  assert.equal(deriveShortName("University"), "UNIVERSITY");
  assert.equal(deriveShortName("Greenfield International Academy of Sciences").length <= 12, true);
  assert.equal(deriveShortName("X", "  custom ").toString(), "CUSTOM");
  assert.equal(deriveShortName(""), "GMIS");
});
test("host to slug", () => {
  assert.equal(schoolSlugFromHost("estamuniversity.gmis.app"), "estamuniversity");
  assert.equal(schoolSlugFromHost("ESTAM.gmis.app:443"), "estam");
  for (const h of ["gmis.app", "www.gmis.app", "a.b.gmis.app", "x.vercel.app", "evil.com", "-x.gmis.app", ""]) assert.equal(schoolSlugFromHost(h), null, h);
});
