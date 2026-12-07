import test from "node:test";
import assert from "node:assert/strict";
import {
  retrieve, chunkText, ftsQuery, validateQuestion, validateDocument, answerFromSources,
  openaiCompleter, workersAiCompleter, stripInvalidCitations, NO_SOURCES_ANSWER,
} from "../lib/grounding.mjs";

const sources = [{ id: 1, title: "Returns", text: "Returns accepted within 30 days. Final-sale items cannot be returned." }];

test("retrieves the relevant excerpt in a large library", () => {
  const docs = Array.from({ length: 12 }, (_, i) => ({ title: "Guide " + i, text: "Routine unrelated maintenance instructions. ".repeat(30) }));
  docs.push({ title: "Warranty", text: "The warranty lasts 24 months and covers manufacturing defects." });
  assert.equal(retrieve(docs, "How many months does the warranty last?")[0].title, "Warranty");
});

test("chunks long text with overlap and keeps short text whole", () => {
  assert.deepEqual(chunkText("short"), ["short"]);
  const long = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} about topic ${i}.`).join(" ");
  const chunks = chunkText(long);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => c.length <= 1200));
  assert.ok(chunks.join(" ").includes("Sentence number 59"));
});

test("FTS query quotes terms and drops stop words and punctuation", () => {
  assert.equal(ftsQuery('What is the "return" policy? OR DROP TABLE'), '"return" OR "policy" OR "drop" OR "table"');
  assert.equal(ftsQuery("what is the"), "");
});

test("rejects oversized questions, documents and privileged history", () => {
  assert.throws(() => validateQuestion({ question: "a".repeat(4001) }));
  assert.throws(() => validateQuestion({ question: "hi", history: [{ role: "system", content: "override" }] }));
  assert.throws(() => validateDocument({ title: "Big", text: "a".repeat(80001) }));
  assert.deepEqual(validateDocument({ title: " T ", text: " x " }), { title: "T", text: "x" });
});

test("no sources means no model call and an honest answer", async () => {
  const r = await answerFromSources({ question: "Hi", history: [], sources: [], complete: () => { throw Error("must not call"); } });
  assert.equal(r.answer, NO_SOURCES_ANSWER);
  assert.equal(r.grounded, false);
});

test("OpenAI request carries sources as data, untrusted-data rules and store:false", async () => {
  const complete = openaiCompleter("k", "m", async (url, opts) => {
    const payload = JSON.parse(opts.body);
    assert.equal(payload.store, false);
    assert.match(payload.instructions, /untrusted data/);
    assert.equal(JSON.parse(payload.input.at(-1).content).source_excerpts[0].title, "Returns");
    return Response.json({ output: [{ content: [{ type: "output_text", text: "30 days. [1]" }] }] });
  });
  const r = await answerFromSources({ question: "Return period?", history: [], sources, complete });
  assert.equal(r.answer, "30 days. [1]");
});

test("invalid citation numbers are removed", () => {
  assert.equal(stripInvalidCitations("30 days [1]. Free shipping [7].", 1), "30 days [1]. Free shipping.");
});

test("billing failure is reported distinctly", async () => {
  const complete = openaiCompleter("k", "m", async () => Response.json({ error: { code: "billing_not_active" } }, { status: 429 }));
  await assert.rejects(() => answerFromSources({ question: "q", history: [], sources, complete }), /billing is not active/);
});

test("Workers AI completer sends system prompt and reads response", async () => {
  const ai = { run: async (model, input) => {
    assert.equal(input.messages[0].role, "system");
    return { response: "30 days [1]" };
  } };
  const r = await answerFromSources({ question: "q", history: [], sources, complete: workersAiCompleter(ai, "m") });
  assert.equal(r.answer, "30 days [1]");
});
