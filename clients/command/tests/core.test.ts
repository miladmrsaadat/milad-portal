import { test } from "node:test";
import assert from "node:assert/strict";
import { initial, valid, reconcile, allowed, reorder } from "../src/core.ts";
test("distinct operation IDs and required fields", () => {
  const draft = initial();
  assert.notEqual(draft.operationId, initial().operationId);
  assert(!valid(draft));
  draft.title = "Local idea";
  assert(valid(draft));
  assert(!valid({ ...draft, priority: "fake" }));
  assert(!valid({ ...draft, operationId: "x" }));
});
test("receipt needs matching operation and revision", () => {
  const d = initial();
  const receipt = { operationId: d.operationId, serverId: "s", revision: "r" };
  assert.equal(reconcile(d, null), "pending");
  assert.equal(reconcile(d, receipt), "acknowledged");
  assert.equal(reconcile(d, { ...receipt, revision: "" }), "conflict");
  assert.equal(reconcile(d, { ...receipt, operationId: "other" }), "conflict");
});
test("launcher requires exact URL match", () => {
  const sites = ["https://chatgpt.com/"];
  assert(allowed(sites[0], sites));
  for (const s of [
    "file:///C:/bad",
    "https://chatgpt.com/?token=123",
    "javascript:alert(1)",
    "https://chatgpt.com.evil/",
    "https://chatgpt.com@evil.example",
    "../test",
    "cmd /c echo",
  ])
    assert(!allowed(s, sites));
});
test("reorder cannot inject new sites", () => {
  const sites = ["A", "B", "C"];
  assert.deepEqual(reorder(sites, "C", "A"), ["C", "A", "B"]);
  assert.deepEqual(reorder(sites, "bad", "A"), sites);
});
