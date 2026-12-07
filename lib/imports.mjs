import { LIMITS, UserError, validateDocument } from "./grounding.mjs";

/** Parse a knowledge backup: an array of {title,text} or {documents:[...]}. IDs are ignored. */
export function parseKnowledge(value) {
  const data = typeof value === "string" ? JSON.parse(value) : value;
  const docs = Array.isArray(data) ? data : data?.documents;
  if (!Array.isArray(docs) || docs.length > LIMITS.docs) throw new UserError(`Import must contain at most ${LIMITS.docs} documents.`);
  return docs.map(validateDocument);
}

/** Parse a test-suite backup: an array of {question,expected} or {tests:[...]}. */
export function parseCases(value) {
  const data = typeof value === "string" ? JSON.parse(value) : value;
  const tests = Array.isArray(data) ? data : data?.tests;
  if (!Array.isArray(tests) || tests.length > LIMITS.tests) throw new UserError(`Import must contain at most ${LIMITS.tests} test questions.`);
  return tests.map((t) => {
    if (
      !t ||
      typeof t.question !== "string" ||
      !t.question.trim() ||
      t.question.length > 4000 ||
      typeof t.expected !== "string" ||
      !t.expected.trim() ||
      t.expected.length > 4000
    )
      throw new UserError("Each test needs a question and expected answer, each under 4,000 characters.");
    return { question: t.question.trim(), expected: t.expected.trim() };
  });
}
