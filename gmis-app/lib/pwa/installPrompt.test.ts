import test from "node:test";
import assert from "node:assert/strict";
import { isDue, recordDismissal, recordInstalled, readState, writeState, EMPTY_STATE, isIosSafari } from "./installPrompt.ts";

const D = 24 * 60 * 60 * 1000;
test("fresh state is due", () => assert.equal(isDue(EMPTY_STATE, 1e12), true));
test("1st dismissal snoozes 7 days", () => {
  const s = recordDismissal(EMPTY_STATE, 1000);
  assert.equal(isDue(s, 1000 + 7 * D - 1), false);
  assert.equal(isDue(s, 1000 + 7 * D), true);
});
test("2nd dismissal snoozes 30 days, 3rd stops", () => {
  const s2 = recordDismissal(recordDismissal(EMPTY_STATE, 0), 8 * D);
  assert.equal(isDue(s2, 8 * D + 30 * D - 1), false);
  assert.equal(isDue(s2, 8 * D + 30 * D), true);
  const s3 = recordDismissal(s2, 100 * D);
  assert.equal(isDue(s3, 1e15), false);
});
test("installed never due", () => assert.equal(isDue(recordInstalled(EMPTY_STATE), 1e15), false));
test("storage is per slug and survives bad data", () => {
  const m = new Map<string, string>();
  const st = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  writeState("a", recordDismissal(EMPTY_STATE, 5), st);
  assert.equal(readState("a", st).dismissals, 1);
  assert.equal(readState("b", st).dismissals, 0);
  m.set("gmis:install_prompt:c", "{bad");
  assert.equal(readState("c", st).dismissals, 0);
});
test("iOS detection", () => {
  const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
  assert.equal(isIosSafari(safari, 5), true);
  assert.equal(isIosSafari(safari.replace("Version/17.0", "CriOS/120"), 5), false);
  assert.equal(isIosSafari(safari.replace("Safari/604.1", "Safari/604.1 Instagram 300"), 5), false);
  assert.equal(isIosSafari("Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36", 5), false);
});
