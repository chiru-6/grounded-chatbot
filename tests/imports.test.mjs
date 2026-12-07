import test from "node:test";
import assert from "node:assert/strict";
import { parseKnowledge, parseCases } from "../lib/imports.mjs";

test("knowledge export can be reimported without trusting IDs", () => {
  assert.deepEqual(parseKnowledge(JSON.stringify([{ id: "old", title: " Guide ", text: " Useful facts " }])), [{ title: "Guide", text: "Useful facts" }]);
  assert.deepEqual(parseKnowledge({ documents: [{ title: "A", text: "b", source: "x" }] }), [{ title: "A", text: "b" }]);
});

test("malformed imports are rejected", () => {
  for (const v of ["{bad}", JSON.stringify([{ title: 2, text: "f" }]), JSON.stringify([{ title: "G", text: "" }])]) assert.throws(() => parseKnowledge(v));
  assert.throws(() => parseKnowledge([{ title: "G", text: "a".repeat(80001) }]));
});

test("test suite imports keep expected answers and reject bad types", () => {
  assert.deepEqual(parseCases({ tests: [{ question: "When?", expected: "Tomorrow" }] }), [{ question: "When?", expected: "Tomorrow" }]);
  assert.throws(() => parseCases([{ question: "When?", expected: 4 }]));
});
