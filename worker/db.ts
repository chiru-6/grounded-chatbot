// D1 storage: documents, full-text search chunks, feedback inbox, test suite, usage counter.
// The schema is created automatically on first use, so there is no separate migration step.
import { chunkText, ftsQuery, LIMITS, UserError } from "../lib/grounding.mjs";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS documents (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     title TEXT NOT NULL,
     text TEXT NOT NULL,
     source TEXT NOT NULL DEFAULT 'manual',
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
     title, text, doc_id UNINDEXED, position UNINDEXED, tokenize = 'porter unicode61')`,
  `CREATE TABLE IF NOT EXISTS feedback (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     kind TEXT NOT NULL CHECK (kind IN ('up','down','gap')),
     question TEXT NOT NULL,
     answer TEXT,
     sources TEXT,
     comment TEXT,
     status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','applied','dismissed')),
     created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE INDEX IF NOT EXISTS feedback_status ON feedback(status, created_at)`,
  `CREATE TABLE IF NOT EXISTS tests (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     question TEXT NOT NULL,
     expected TEXT NOT NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, answers INTEGER NOT NULL DEFAULT 0)`,
];

let schemaReady: Promise<void> | null = null;
export function ensureSchema(db: D1Database) {
  schemaReady ??= db
    .batch(SCHEMA.map((s) => db.prepare(s)))
    .then(() => undefined)
    .catch((e) => {
      schemaReady = null;
      throw e;
    });
  return schemaReady;
}

export type DocInput = { title: string; text: string };
export type Source = { id: number; title: string; text: string };

// ---------- documents ----------

export async function listDocuments(db: D1Database) {
  const { results } = await db
    .prepare(`SELECT id, title, source, length(text) AS chars, updated_at FROM documents ORDER BY updated_at DESC, id DESC`)
    .all();
  return results;
}

export async function getDocument(db: D1Database, id: number) {
  return db.prepare(`SELECT id, title, text, source, created_at, updated_at FROM documents WHERE id = ?`).bind(id).first();
}

/** Id of an identical existing document (same title and text), compared inside D1. */
export async function findDuplicate(db: D1Database, doc: DocInput) {
  const row = await db.prepare(`SELECT id FROM documents WHERE title = ? AND text = ? LIMIT 1`).bind(doc.title, doc.text).first<{ id: number }>();
  return row?.id ?? null;
}

export async function exportDocuments(db: D1Database) {
  const { results } = await db.prepare(`SELECT title, text, source FROM documents ORDER BY id`).all();
  return results;
}

async function checkCapacity(db: D1Database, addingDocs: number, addingChars: number, excludeId?: number) {
  const row = await db
    .prepare(`SELECT count(*) AS n, coalesce(sum(length(text)),0) AS chars FROM documents WHERE id != ?`)
    .bind(excludeId ?? -1)
    .first<{ n: number; chars: number }>();
  if ((row?.n ?? 0) + addingDocs > LIMITS.docs) throw new UserError(`The knowledge base is limited to ${LIMITS.docs} documents.`);
  if ((row?.chars ?? 0) + addingChars > LIMITS.totalChars)
    throw new UserError(`The knowledge base is limited to ${LIMITS.totalChars.toLocaleString()} characters.`);
}

function chunkStatements(db: D1Database, docId: number, doc: DocInput) {
  return chunkText(doc.text).map((text: string, position: number) =>
    db.prepare(`INSERT INTO chunks_fts (title, text, doc_id, position) VALUES (?, ?, ?, ?)`).bind(doc.title, text, docId, position),
  );
}

export async function createDocuments(db: D1Database, docs: DocInput[], source = "manual") {
  await checkCapacity(db, docs.length, docs.reduce((n, d) => n + d.text.length, 0));
  const ids: number[] = [];
  for (const doc of docs) {
    const row = await db
      .prepare(`INSERT INTO documents (title, text, source) VALUES (?, ?, ?) RETURNING id`)
      .bind(doc.title, doc.text, source)
      .first<{ id: number }>();
    const id = row!.id;
    const stmts = chunkStatements(db, id, doc);
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
    ids.push(id);
  }
  return ids;
}

export async function updateDocument(db: D1Database, id: number, doc: DocInput) {
  const existing = await db.prepare(`SELECT id FROM documents WHERE id = ?`).bind(id).first();
  if (!existing) throw new UserError("Document not found.", 404);
  await checkCapacity(db, 0, doc.text.length, id);
  await db.batch([
    db.prepare(`UPDATE documents SET title = ?, text = ?, updated_at = datetime('now') WHERE id = ?`).bind(doc.title, doc.text, id),
    db.prepare(`DELETE FROM chunks_fts WHERE doc_id = ?`).bind(id),
    ...chunkStatements(db, id, doc),
  ]);
}

export async function deleteDocument(db: D1Database, id: number) {
  await db.batch([
    db.prepare(`DELETE FROM documents WHERE id = ?`).bind(id),
    db.prepare(`DELETE FROM chunks_fts WHERE doc_id = ?`).bind(id),
  ]);
}

// ---------- retrieval ----------

/** Full-text search. Small libraries return every chunk when anything matches, so the model sees full context. */
export async function searchKnowledge(db: D1Database, question: string, max = 8): Promise<Source[]> {
  const match = ftsQuery(question);
  if (!match) return [];
  const total = (await db.prepare(`SELECT count(*) AS n FROM chunks_fts`).first<{ n: number }>())?.n ?? 0;
  if (!total) return [];
  const { results } = await db
    .prepare(
      `SELECT title, text, doc_id, position FROM chunks_fts WHERE chunks_fts MATCH ? ORDER BY bm25(chunks_fts, 3.0, 1.0) LIMIT ?`,
    )
    .bind(match, max)
    .all<{ title: string; text: string }>();
  if (!results.length) return [];
  if (total <= max) {
    const all = await db
      .prepare(`SELECT title, text FROM chunks_fts ORDER BY CAST(doc_id AS INTEGER), CAST(position AS INTEGER)`)
      .all<{ title: string; text: string }>();
    // Best matches first, then the rest of the (small) library.
    const seen = new Set(results.map((r) => r.title + "\u0000" + r.text));
    const rest = all.results.filter((r) => !seen.has(r.title + "\u0000" + r.text));
    return [...results, ...rest].map((r, i) => ({ id: i + 1, title: r.title, text: r.text }));
  }
  return results.map((r, i) => ({ id: i + 1, title: r.title, text: r.text }));
}

// ---------- feedback ----------

export async function addFeedback(
  db: D1Database,
  f: { kind: "up" | "down" | "gap"; question: string; answer?: string | null; sources?: unknown; comment?: string | null },
) {
  await db
    .prepare(`INSERT INTO feedback (kind, question, answer, sources, comment) VALUES (?, ?, ?, ?, ?)`)
    .bind(f.kind, f.question, f.answer ?? null, f.sources ? JSON.stringify(f.sources) : null, f.comment ?? null)
    .run();
}

export async function listFeedback(db: D1Database, status: string) {
  const { results } = await db
    .prepare(
      `SELECT id, kind, question, answer, sources, comment, status, created_at FROM feedback
       WHERE (? = 'all' OR status = ?) ORDER BY created_at DESC, id DESC LIMIT 300`,
    )
    .bind(status, status)
    .all();
  return results;
}

export async function setFeedbackStatus(db: D1Database, id: number, status: "new" | "applied" | "dismissed") {
  await db.prepare(`UPDATE feedback SET status = ? WHERE id = ?`).bind(status, id).run();
}

export async function getFeedback(db: D1Database, id: number) {
  return db.prepare(`SELECT id, kind, question, answer, comment, status FROM feedback WHERE id = ?`).bind(id).first<{
    id: number;
    question: string;
  }>();
}

// ---------- tests ----------

export async function listTests(db: D1Database) {
  const { results } = await db.prepare(`SELECT id, question, expected FROM tests ORDER BY id`).all();
  return results;
}

export async function addTests(db: D1Database, tests: { question: string; expected: string }[]) {
  const n = (await db.prepare(`SELECT count(*) AS n FROM tests`).first<{ n: number }>())?.n ?? 0;
  if (n + tests.length > LIMITS.tests) throw new UserError(`The test suite is limited to ${LIMITS.tests} questions.`);
  if (!tests.length) return;
  await db.batch(tests.map((t) => db.prepare(`INSERT INTO tests (question, expected) VALUES (?, ?)`).bind(t.question, t.expected)));
}

export async function deleteTest(db: D1Database, id: number) {
  await db.prepare(`DELETE FROM tests WHERE id = ?`).bind(id).run();
}

// ---------- usage ----------

export async function countAnswer(db: D1Database) {
  const day = new Date().toISOString().slice(0, 10);
  const row = await db
    .prepare(`INSERT INTO usage (day, answers) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET answers = answers + 1 RETURNING answers`)
    .bind(day)
    .first<{ answers: number }>();
  return row?.answers ?? 1;
}

export async function stats(db: D1Database) {
  const day = new Date().toISOString().slice(0, 10);
  const [docs, fb, usage, tests] = await db.batch([
    db.prepare(`SELECT count(*) AS documents, coalesce(sum(length(text)),0) AS chars FROM documents`),
    db.prepare(`SELECT kind, count(*) AS n FROM feedback WHERE status = 'new' GROUP BY kind`),
    db.prepare(`SELECT answers FROM usage WHERE day = ?`).bind(day),
    db.prepare(`SELECT count(*) AS n FROM tests`),
  ]);
  const newFeedback: Record<string, number> = { up: 0, down: 0, gap: 0 };
  for (const r of fb.results as { kind: string; n: number }[]) newFeedback[r.kind] = r.n;
  return {
    ...(docs.results[0] as { documents: number; chars: number }),
    newFeedback,
    answersToday: (usage.results[0] as { answers?: number } | undefined)?.answers ?? 0,
    tests: (tests.results[0] as { n: number }).n,
  };
}
