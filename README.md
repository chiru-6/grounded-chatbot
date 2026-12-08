# Grounded

**Live demo: [grounded-chatbot.chirandan.workers.dev](https://grounded-chatbot.chirandan.workers.dev)**

A public chatbot that answers **only from your own knowledge base**, cites its sources, says "I don't know" when the sources don't cover a question, and **keeps improving from visitor feedback**.

- **Public chat (`/`)**: anyone can ask questions. Answers come with numbered citations and the source excerpts, and visitors rate each answer with 👍 / 👎 (plus an optional correction).
- **Admin (`/admin`)**: protected by a token. You manage the knowledge base, review feedback and run an accuracy test suite.
- **Runs on Cloudflare's free plan**: a Worker, a D1 database with full-text search, and Workers AI (Llama 3.3 70B). An OpenAI key is optional.

## How it keeps getting better

```
 visitor asks ──► full-text search over your knowledge ──► model answers from excerpts only, with [1] [2] citations
      │                                   │
      │ 👎 + "the right answer is…"       │ nothing found → logged as "Couldn't answer"
      ▼                                   ▼
            Admin → Improve inbox: write the correct answer once, click Teach
                     ├─► saved as a new knowledge entry  (the bot answers correctly from now on)
                     └─► saved as a regression test      (Accuracy lab shows if it ever breaks)
```

This is **retrieval-based learning**, not fine-tuning. Every improvement is a readable, editable document, so you can see exactly why the bot says what it says, and correct or delete it. It also avoids training the model on unreviewed public input. Nothing a visitor types changes the bot until you approve it in the inbox.

## Deploy (about 5 minutes, free)

You need Node.js 22.13 or later and a free Cloudflare account.

```bash
git clone https://github.com/chiru-6/grounded-chatbot
cd grounded-chatbot
npm install
npm run setup
```

`npm run setup` does the following:
1. Opens a browser so you can sign in to Cloudflare (`wrangler login`).
2. Creates the `grounded-db` D1 database and writes its ID into `wrangler.jsonc` (commit that change).
3. Builds and deploys the Worker.
4. Generates an **admin token**, stores it as a Cloudflare secret, and prints it **once**. Save it somewhere safe.

It prints your live URL, for example `https://grounded-chatbot.<you>.workers.dev`. Open `/admin`, sign in with the token and add your knowledge. The public chat unlocks once there's at least one document.

Later deploys: `npm run deploy`. The database schema is created automatically, so there are no migrations to run.

### Optional settings

| What | How |
|---|---|
| General answers for questions outside your documents | On by default (`GENERAL_ANSWERS` in `wrangler.jsonc`). They're labeled "General AI answer · not from checked sources" in the chat, and each one also goes to the Improve inbox. Set it to `"off"` to answer only from your documents. |
| Use another AI provider for those general answers | `npx wrangler secret put FALLBACK_API_KEY`, then set `FALLBACK_BASE_URL` and `FALLBACK_MODEL` in `wrangler.jsonc`. Any OpenAI-compatible API works, for example OpenAI `https://api.openai.com/v1`, Google Gemini `https://generativelanguage.googleapis.com/v1beta/openai`, Groq `https://api.groq.com/openai/v1` or OpenRouter `https://openrouter.ai/api/v1`. Without a key, the free Workers AI model is used. |
| Use OpenAI instead of Workers AI | `npx wrangler secret put OPENAI_API_KEY` (requires active API billing). The model is set with `OPENAI_MODEL` in `wrangler.jsonc`. |
| Change the free model | `WORKERS_AI_MODEL` in `wrangler.jsonc` |
| Bot name | `BOT_NAME` in `wrangler.jsonc` |
| Daily answer cap (protects quota/bill) | `MAX_DAILY_ANSWERS` (default 500 per UTC day) |
| Per-visitor rate limit | `ratelimits` in `wrangler.jsonc` (default 10 questions/minute) |
| Rotate the admin token | `npx wrangler secret put ADMIN_TOKEN` |
| Custom domain | Cloudflare dashboard → Workers → grounded-chatbot → Settings → Domains |

Workers AI's free allowance is 10,000 "neurons" a day. If it runs out, visitors see a "try again tomorrow" message, and you aren't charged on the free plan.

## Using the admin page

- **Knowledge**: drag in **PDF and Word (.docx)** files (or `.txt`/`.md`, up to 25 MB each), paste text, import/export JSON backups, edit and delete documents. Text is extracted in your browser, and long files are split into parts automatically. Scanned PDFs without selectable text and old `.doc` files aren't supported. "Test knowledge search" shows which excerpts the bot would read for a question, without calling the AI.
- **Improve**: the feedback inbox, with three kinds of item:
  - *Wrong or unhelpful*: a 👎 with the visitor's comment. Write the correct answer, then click **Teach**.
  - *Couldn't answer*: questions where search found nothing. These are your best guide to what knowledge to add next.
  - *Helpful*: 👍 answers. Click **Teach** with only "Add as test" ticked to lock in good behaviour.
- **Accuracy lab**: run every saved test question through the bot after you change the knowledge, mark each answer Pass or Needs improvement, and export the results. Admin test runs don't count toward rate limits or the daily cap.

## Local development

```bash
cp .dev.vars.example .dev.vars   # set ADMIN_TOKEN; FAKE_AI=1 for offline use
npm run dev:offline              # http://localhost:5173 (no Cloudflare login; fake model quotes the top excerpt)
npm run dev                      # same, but with real Workers AI (needs `npx wrangler login`)
npm test && npm run typecheck && npm run lint
```

## Architecture

| Piece | File |
|---|---|
| Worker API (public + admin routes, auth, rate limiting) | `worker/index.ts` |
| D1 schema, FTS5 search, feedback, tests, usage counter | `worker/db.ts` |
| Chunking, prompts, citation checks, OpenAI / Workers AI providers | `lib/grounding.mjs` |
| Public chat UI | `app/page.tsx` |
| Admin UI | `app/admin/page.tsx` |
| Cloudflare config | `wrangler.jsonc` |

Security notes:
- Admin routes need `Authorization: Bearer <ADMIN_TOKEN>`. The comparison is constant-time, and failed attempts are rate-limited.
- Cross-origin POSTs are rejected.
- Request bodies are size-capped and validated field by field.
- Retrieved text is passed to the model as untrusted data, and citations to sources that don't exist are stripped.
- Prompt-injection resistance is best-effort, not guaranteed.

Limits: 500 documents, 80,000 characters each, 5,000,000 characters in total. Questions can be up to 4,000 characters, and the test suite holds up to 200 tests.

## Ideas for next steps

- Semantic search (Workers AI embeddings + Vectorize) alongside full-text search, to catch paraphrases.
- An LLM-as-judge option in the Accuracy lab to pre-score answers before human review.
- Export reviewed Q&A pairs as a fine-tuning dataset once there are a few hundred.
