/* eslint-disable @typescript-eslint/no-explicit-any -- request bodies are validated field by field */
import handler from "vinext/server/fetch-handler";
import {
  answerFromSources,
  LIMITS,
  openaiCompleter,
  searchQuery,
  UserError,
  validateDocument,
  validateQuestion,
  workersAiCompleter,
  chatCompletionsCompleter,
} from "../lib/grounding.mjs";
import { parseCases, parseKnowledge } from "../lib/imports.mjs";
import * as store from "./db";

type Env = Cloudflare.Env;

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

function provider(env: Env) {
  // Offline development only: answers by quoting the best excerpt, so the UI can be tested without any AI account.
  if (env.FAKE_AI === "1")
    return {
      name: "fake (offline dev)",
      complete: async ({ instructions, messages }: { instructions: string; messages: { content: string }[] }) => {
        if (instructions.includes("general knowledge")) return "General answer (fake): " + messages.at(-1)!.content;
        const p = JSON.parse(messages.at(-1)!.content);
        const words = String(p.question).toLowerCase().match(/[a-z]{4,}/g) || [];
        const hit = p.source_excerpts.find((s: { text: string }) => words.some((w) => s.text.toLowerCase().includes(w)));
        return hit ? "From the sources: " + hit.text.slice(0, 300) + " [1]" : "NOT_IN_SOURCES";
      },
    };
  if (env.OPENAI_API_KEY) return { name: "openai", complete: openaiCompleter(env.OPENAI_API_KEY, env.OPENAI_MODEL || "gpt-6.2-sol") };
  if (env.AI) return { name: "workers-ai", complete: workersAiCompleter(env.AI, env.WORKERS_AI_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast") };
  return null;
}

/** Model for questions the knowledge base doesn't cover. GENERAL_ANSWERS="off" disables it. */
function fallbackProvider(env: Env) {
  if (env.GENERAL_ANSWERS === "off") return null;
  const primary = provider(env);
  if (env.FALLBACK_API_KEY) {
    const external = chatCompletionsCompleter(env.FALLBACK_BASE_URL || "https://api.openai.com/v1", env.FALLBACK_API_KEY, env.FALLBACK_MODEL || "gpt-4o-mini");
    return {
      name: "fallback-api",
      // If the external provider fails (bad key, wrong URL/model, quota), use the main model instead of erroring.
      complete: async (args: { instructions: string; messages: { role: string; content: string }[] }) => {
        try {
          return await external(args);
        } catch (e) {
          console.error("Fallback API failed, using main model:", (e as Error).name === "TimeoutError" ? "timed out after 20s" : (e as Error).message);
          if (!primary) throw e;
          return primary.complete(args);
        }
      },
    };
  }
  return primary;
}

async function readJson(request: Request, maxBytes: number): Promise<any> {
  if (!request.headers.get("content-type")?.includes("application/json")) throw new UserError("JSON required.", 415);
  const reader = request.body?.getReader();
  if (!reader) throw new UserError("Request body required.");
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      throw new UserError("Request is too large.", 413);
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const p of parts) {
    bytes.set(p, offset);
    offset += p.length;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new UserError("Invalid JSON.");
  }
}

async function sha256(s: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
}

async function isAdmin(request: Request, env: Env) {
  const header = request.headers.get("authorization") || "";
  if (!env.ADMIN_TOKEN || !header.startsWith("Bearer ")) return false;
  const [a, b] = await Promise.all([sha256(header.slice(7)), sha256(env.ADMIN_TOKEN)]);
  return (crypto.subtle as SubtleCrypto & { timingSafeEqual(a: ArrayBufferView, b: ArrayBufferView): boolean }).timingSafeEqual(a, b);
}

const clientIp = (request: Request) => request.headers.get("cf-connecting-ip") || "local";

async function limited(env: Env, key: string) {
  if (!env.CHAT_LIMITER) return false;
  const { success } = await env.CHAT_LIMITER.limit({ key });
  return !success;
}

const idFrom = (path: string, prefix: string) => {
  const n = Number(path.slice(prefix.length));
  if (!Number.isInteger(n) || n < 1) throw new UserError("Not found.", 404);
  return n;
};

// ---------------- public API ----------------

async function chat(request: Request, env: Env, admin: boolean) {
  const data = await readJson(request, 200_000);
  const { question, history } = validateQuestion(data);
  if (!admin && (await limited(env, "chat:" + clientIp(request))))
    throw new UserError("You're sending questions too quickly. Please wait a minute and try again.", 429);

  const sources = await store.searchKnowledge(env.DB, searchQuery(question, history));
  const ai = provider(env);
  const fallback = fallbackProvider(env);
  const needsModel = sources.length > 0 || !!fallback;
  if (needsModel && !ai && !fallback) throw new UserError("AI is not configured on this server yet.", 503);
  if (needsModel && !admin) {
    const used = await store.countAnswer(env.DB);
    if (used > Number(env.MAX_DAILY_ANSWERS || 500))
      throw new UserError("This assistant has reached its daily limit. Please come back tomorrow.", 429);
  }
  const result = await answerFromSources({
    question,
    history,
    sources,
    complete: (ai ?? fallback)!.complete,
    fallback: fallback?.complete,
    botName: env.BOT_NAME,
  });
  // Questions the knowledge base couldn't answer go to the admin's Improve inbox.
  if (result.missing && !admin) await store.addFeedback(env.DB, { kind: "gap", question, answer: result.general ? result.answer : null });
  const body: Partial<typeof result> = { ...result };
  delete body.missing;
  return json(body);
}

async function feedback(request: Request, env: Env) {
  if (await limited(env, "feedback:" + clientIp(request))) throw new UserError("Too many requests. Please wait a minute.", 429);
  const d = await readJson(request, 100_000);
  if (!["up", "down"].includes(d?.kind)) throw new UserError("Invalid feedback.");
  if (typeof d.question !== "string" || !d.question.trim() || d.question.length > LIMITS.question) throw new UserError("Invalid feedback.");
  if (typeof d.answer !== "string" || d.answer.length > 20000) throw new UserError("Invalid feedback.");
  const comment = typeof d.comment === "string" ? d.comment.trim().slice(0, LIMITS.comment) : null;
  const sources = Array.isArray(d.sources)
    ? d.sources.slice(0, 8).map((s: any) => ({ title: String(s?.title ?? "").slice(0, 160), text: String(s?.text ?? "").slice(0, 1500) }))
    : null;
  await store.addFeedback(env.DB, { kind: d.kind, question: d.question.trim(), answer: d.answer, sources, comment: comment || null });
  return json({ ok: true });
}

// ---------------- admin API ----------------

async function adminRoute(request: Request, env: Env, path: string) {
  const db = env.DB;
  const m = request.method;
  const r = path.slice("/api/admin".length) || "/";

  if (r === "/check" && m === "GET") return json({ ok: true });
  if (r === "/stats" && m === "GET") return json({ ...(await store.stats(db)), provider: provider(env)?.name ?? null, fallback: fallbackProvider(env)?.name ?? null });

  if (r === "/documents" && m === "GET") return json({ documents: await store.listDocuments(db) });
  if (r === "/documents" && m === "POST") {
    const d = await readJson(request, 400_000);
    const doc = validateDocument(d);
    const existing = await store.findDuplicate(db, doc);
    if (existing) return json({ id: existing, duplicate: true });
    const source = ["feedback", "upload"].includes(d.source) ? d.source : "manual";
    const [id] = await store.createDocuments(db, [doc], source);
    return json({ id }, 201);
  }
  if (r === "/documents/import" && m === "POST") {
    const docs = parseKnowledge(await readJson(request, 6_000_000));
    const fresh = [];
    for (const d of docs) if (!(await store.findDuplicate(db, d))) fresh.push(d);
    await store.createDocuments(db, fresh, "import");
    return json({ added: fresh.length, skipped: docs.length - fresh.length });
  }
  if (r === "/documents/export" && m === "GET") return json({ documents: await store.exportDocuments(db) });
  if (r.startsWith("/documents/")) {
    const id = idFrom(r, "/documents/");
    if (m === "GET") {
      const doc = await store.getDocument(db, id);
      return doc ? json(doc) : json({ error: "Not found." }, 404);
    }
    if (m === "PUT") {
      await store.updateDocument(db, id, validateDocument(await readJson(request, 200_000)));
      return json({ ok: true });
    }
    if (m === "DELETE") {
      await store.deleteDocument(db, id);
      return json({ ok: true });
    }
  }

  if (r === "/search" && m === "GET") {
    const q = new URL(request.url).searchParams.get("q") || "";
    return json({ sources: q.trim() ? await store.searchKnowledge(db, q.slice(0, LIMITS.question)) : [] });
  }

  if (r === "/feedback" && m === "GET") {
    const status = new URL(request.url).searchParams.get("status") || "new";
    if (!["new", "applied", "dismissed", "all"].includes(status)) throw new UserError("Invalid status.");
    return json({ feedback: await store.listFeedback(db, status) });
  }
  if (r.startsWith("/feedback/") && m === "POST") {
    const id = idFrom(r, "/feedback/");
    const d = await readJson(request, 200_000);
    const item = await store.getFeedback(db, id);
    if (!item) throw new UserError("Not found.", 404);
    if (d.status === "dismissed" || d.status === "new") {
      await store.setFeedbackStatus(db, id, d.status);
      return json({ ok: true });
    }
    // "Teach": turn a reviewed answer into knowledge and/or a regression test.
    const question = typeof d.question === "string" && d.question.trim() ? d.question.trim() : item.question;
    const answer = typeof d.answer === "string" ? d.answer.trim() : "";
    if (!answer || answer.length > LIMITS.docText) throw new UserError("Write the correct answer first.");
    if (d.addKnowledge) {
      const title = ("Q&A: " + question).slice(0, LIMITS.title);
      await store.createDocuments(db, [validateDocument({ title, text: `Question: ${question}\n\nAnswer: ${answer}` })], "feedback");
    }
    if (d.addTest) await store.addTests(db, [{ question: question.slice(0, 4000), expected: answer.slice(0, 4000) }]);
    await store.setFeedbackStatus(db, id, "applied");
    return json({ ok: true });
  }

  if (r === "/tests" && m === "GET") return json({ tests: await store.listTests(db) });
  if (r === "/tests" && m === "POST") {
    await store.addTests(db, parseCases([await readJson(request, 20_000)]));
    return json({ ok: true }, 201);
  }
  if (r === "/tests/import" && m === "POST") {
    const incoming = parseCases(await readJson(request, 2_000_000));
    const existing = (await store.listTests(db)) as { question: string; expected: string }[];
    const fresh = incoming.filter((t) => !existing.some((e) => e.question === t.question && e.expected === t.expected));
    await store.addTests(db, fresh);
    return json({ added: fresh.length, skipped: incoming.length - fresh.length });
  }
  if (r.startsWith("/tests/") && m === "DELETE") {
    await store.deleteTest(db, idFrom(r, "/tests/"));
    return json({ ok: true });
  }

  return json({ error: "Not found." }, 404);
}

async function api(request: Request, env: Env, path: string) {
  if (!env.DB) return json({ error: "Database binding DB is missing. See README → Deploy." }, 503);
  await store.ensureSchema(env.DB);

  if (request.method !== "GET") {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return json({ error: "Invalid request origin." }, 403);
  }

  if (path === "/api/status" && request.method === "GET") {
    const s = await env.DB.prepare(`SELECT count(*) AS n FROM documents`).first<{ n: number }>();
    return json({ botName: env.BOT_NAME || "Grounded", provider: provider(env)?.name ?? null, documents: s?.n ?? 0 });
  }

  const admin = await isAdmin(request, env);
  if (path === "/api/chat" && request.method === "POST") return chat(request, env, admin);
  if (path === "/api/feedback" && request.method === "POST") return feedback(request, env);

  if (path === "/api/admin" || path.startsWith("/api/admin/")) {
    if (!env.ADMIN_TOKEN) return json({ error: "Admin is disabled: set the ADMIN_TOKEN secret." }, 503);
    if (!admin) {
      if (await limited(env, "admin-fail:" + clientIp(request))) return json({ error: "Too many attempts. Wait a minute." }, 429);
      return json({ error: "Wrong admin token." }, 401);
    }
    return adminRoute(request, env, path);
  }
  return json({ error: "Not found." }, 404);
}

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await api(request, env, url.pathname);
      } catch (error) {
        if (error instanceof UserError) return json({ error: error.message }, (error as UserError & { status: number }).status);
        console.error(error);
        return json({ error: "Something went wrong. Please try again." }, 500);
      }
    }
    return handler.fetch(request, env, ctx);
  },
};

export default worker;
