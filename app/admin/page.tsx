"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  BookOpen, FlaskConical, Inbox, Plus, Trash2, Sparkles, FileText, Upload as UploadIcon, Check, X, Download, LogOut, ThumbsDown, ThumbsUp, HelpCircle, ExternalLink,
} from "@/components/icons";
import { parseCases, parseKnowledge } from "../../lib/imports.mjs";

type DocRow = { id: number; title: string; source: string; chars: number; updated_at: string };
type Feedback = { id: number; kind: "up" | "down" | "gap"; question: string; answer: string | null; comment: string | null; status: string; created_at: string };
type Test = { id: number; question: string; expected: string };
type Result = { id: number; answer: string; error?: string; verdict?: boolean };
type Stats = { documents: number; chars: number; newFeedback: Record<string, number>; answersToday: number; tests: number; provider: string | null; fallback: string | null };
type Source = { id: number; title: string; text: string };

const TOKEN_KEY = "grounded-admin-token";

export default function Admin() {
  const [token, setToken] = useState<string | null>(null);
  const [tokenInput, setTokenInput] = useState("");
  const [remember, setRemember] = useState(false);
  const [tab, setTab] = useState("Improve");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    const t = sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (t) setToken(t);
  }, []);

  const api = useCallback(
    async <T,>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> => {
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (init.json !== undefined) headers["Content-Type"] = "application/json";
      const r = await fetch("/api/admin" + path, { ...init, headers, body: init.json !== undefined ? JSON.stringify(init.json) : undefined });
      const data = (await r.json().catch(() => ({}))) as T & { error?: string };
      if (r.status === 401) {
        signOut();
        throw new Error("Wrong admin token.");
      }
      if (!r.ok) throw new Error(data.error || `Request failed (${r.status}).`);
      return data;
    },
    [token],
  );

  const refreshStats = useCallback(() => {
    if (token) void api<Stats>("/stats").then(setStats).catch((e) => setError(e.message));
  }, [api, token]);
  useEffect(() => {
    refreshStats();
  }, [refreshStats]);

  function signOut() {
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setStats(null);
  }

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const r = await fetch("/api/admin/check", { headers: { Authorization: `Bearer ${tokenInput}` } });
    if (!r.ok) {
      setError(((await r.json().catch(() => ({}))) as { error?: string }).error || "Sign-in failed.");
      return;
    }
    (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, tokenInput);
    setToken(tokenInput);
    setTokenInput("");
  }

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      if (ok) setNotice(ok);
      refreshStats();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!token)
    return (
      <div className="login">
        <form className="card" onSubmit={signIn}>
          <Link className="brand" href="/" prefetch={false}><span className="brand-icon"><Sparkles size={21} /></span>grounded<span className="brand-period">.</span></Link>
          <h2 style={{ marginTop: 28 }}>Admin sign-in</h2>
          <label>Admin token<input type="password" autoComplete="current-password" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} /></label>
          <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Remember on this device</label>
          {error && <div className="error" role="alert">{error}</div>}
          <button className="primary" disabled={!tokenInput}>Sign in</button>
        </form>
      </div>
    );

  const newCount = stats ? stats.newFeedback.down + stats.newFeedback.gap + stats.newFeedback.up : 0;
  const tabs = [
    { name: "Improve", icon: Inbox, count: newCount },
    { name: "Knowledge", icon: BookOpen, count: stats?.documents },
    { name: "Accuracy lab", icon: FlaskConical, count: stats?.tests },
  ];

  return (
    <div className="shell">
      <aside>
        <Link className="brand" href="/" prefetch={false}><span className="brand-icon"><Sparkles size={21} /></span>grounded<span className="brand-period">.</span></Link>
        <div className="workspace">ADMIN</div>
        <nav>
          {tabs.map(({ name, icon: Icon, count }) => (
            <button key={name} className={tab === name ? "nav active" : "nav"} onClick={() => { setTab(name); setError(""); setNotice(""); }}>
              <Icon size={19} />{name}{count !== undefined && <span className="count">{count}</span>}
            </button>
          ))}
        </nav>
        <div className="side-bottom">
          <a className="profile" href="/" target="_blank"><span><ExternalLink size={15} /></span><div>Public chat<small>Open in new tab</small></div></a>
          <button className="profile text-button" onClick={signOut}><span><LogOut size={15} /></span><div>Sign out</div></button>
        </div>
      </aside>
      <main>
        <header>
          <div>{tab}<span className="slash">/</span><span className="muted">Admin</span></div>
          <span className="status">{stats ? `${stats.answersToday} answers today · ${stats.provider ?? "no AI configured"}${stats.fallback ? " · general answers on" : " · general answers off"}` : "Loading…"}</span>
        </header>
        <div className="content">
          {notice && <div className="notice" role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice("")}><X size={16} /></button></div>}
          {error && <div className="error" role="alert">{error}<button aria-label="Dismiss" onClick={() => setError("")}><X size={16} /></button></div>}
          {tab === "Improve" && <Improve api={api} run={run} busy={busy} stats={stats} />}
          {tab === "Knowledge" && <Knowledge api={api} run={run} busy={busy} />}
          {tab === "Accuracy lab" && <Lab api={api} run={run} busy={busy} token={token} />}
        </div>
      </main>
    </div>
  );
}

type Api = <T>(path: string, init?: RequestInit & { json?: unknown }) => Promise<T>;
type Run = (fn: () => Promise<void>, ok?: string) => Promise<void>;

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------- Improve (feedback inbox) ----------------

function Improve({ api, run, busy, stats }: { api: Api; run: Run; busy: boolean; stats: Stats | null }) {
  const [filter, setFilter] = useState("new");
  const [items, setItems] = useState<Feedback[]>([]);
  const [drafts, setDrafts] = useState<Record<number, { answer: string; knowledge: boolean; test: boolean }>>({});

  const load = useCallback(() => api<{ feedback: Feedback[] }>(`/feedback?status=${filter}`).then((d) => setItems(d.feedback)), [api, filter]);
  useEffect(() => { load().catch(() => {}); }, [load]);

  const draft = (f: Feedback) => drafts[f.id] ?? { answer: f.kind === "up" ? f.answer || "" : f.comment || "", knowledge: f.kind !== "up", test: true };
  const setDraft = (f: Feedback, p: Partial<ReturnType<typeof draft>>) => setDrafts((d) => ({ ...d, [f.id]: { ...draft(f), ...p } }));

  const label = { down: ["Wrong or unhelpful", ThumbsDown], gap: ["Not in knowledge", HelpCircle], up: ["Helpful", ThumbsUp] } as const;

  return (
    <section className="panel">
      <div className="eyebrow">THE IMPROVEMENT LOOP</div>
      <h1>Teach it what it got wrong.</h1>
      <p className="intro">
        Visitors flag bad answers and the bot logs questions it couldn&apos;t answer. Write the correct answer once: it becomes new knowledge
        (so the bot answers correctly from now on) and a test (so you notice if it ever breaks again).
      </p>
      {stats && (
        <div className="metrics">
          <div><span>Flagged answers</span><strong>{stats.newFeedback.down}</strong></div>
          <div><span>Not in knowledge</span><strong>{stats.newFeedback.gap}</strong></div>
          <div><span>Helpful ratings</span><strong>{stats.newFeedback.up}</strong></div>
        </div>
      )}
      <div className="filters">
        {["new", "applied", "dismissed", "all"].map((s) => (
          <button key={s} className={filter === s ? "selected-pass" : "secondary"} onClick={() => setFilter(s)}>{s[0].toUpperCase() + s.slice(1)}</button>
        ))}
      </div>
      {!items.length && <div className="empty-library"><Inbox size={30} /><h3>Nothing here.</h3><p>New ratings and unanswered questions will show up here.</p></div>}
      {items.map((f) => {
        const [text, Icon] = label[f.kind];
        const d = draft(f);
        return (
          <div className="test" key={f.id}>
            <div className="section-heading">
              <span className={`tag tag-${f.kind}`}><Icon size={14} />{text}</span>
              <small className="muted">{new Date(f.created_at + "Z").toLocaleString()} · {f.status}</small>
            </div>
            <h3>{f.question}</h3>
            {f.answer && <p className="test-answer">{f.kind === "gap" && <strong>General AI answered: </strong>}{f.answer}</p>}
            {f.comment && <p><strong>Visitor said:</strong> {f.comment}</p>}
            {f.status === "new" && (
              <>
                <label>{f.kind === "up" ? "Expected answer for the test" : "Correct answer"}
                  <textarea rows={3} value={d.answer} onChange={(e) => setDraft(f, { answer: e.target.value })} placeholder="Write the answer the bot should give…" />
                </label>
                <div className="review">
                  <label className="check"><input type="checkbox" checked={d.knowledge} onChange={(e) => setDraft(f, { knowledge: e.target.checked })} />Add to knowledge</label>
                  <label className="check"><input type="checkbox" checked={d.test} onChange={(e) => setDraft(f, { test: e.target.checked })} />Add as test</label>
                  <button className="secondary" disabled={busy} onClick={() => run(async () => { await api(`/feedback/${f.id}`, { method: "POST", json: { status: "dismissed" } }); await load(); }, "Dismissed.")}>Dismiss</button>
                  <button className="primary" disabled={busy || !d.answer.trim() || (!d.knowledge && !d.test)} onClick={() => run(async () => {
                    await api(`/feedback/${f.id}`, { method: "POST", json: { answer: d.answer, addKnowledge: d.knowledge, addTest: d.test } });
                    await load();
                  }, d.knowledge ? "Learned. New answers will use this." : "Saved as a test.")}><Check size={15} />Teach</button>
                </div>
              </>
            )}
            {f.status !== "new" && (
              <button className="text-button" disabled={busy} onClick={() => run(async () => { await api(`/feedback/${f.id}`, { method: "POST", json: { status: "new" } }); await load(); })}>Move back to New</button>
            )}
          </div>
        );
      })}
    </section>
  );
}

// ---------------- Knowledge ----------------

function Knowledge({ api, run, busy }: { api: Api; run: Run; busy: boolean }) {
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [probe, setProbe] = useState("");
  const [probeResults, setProbeResults] = useState<Source[] | null>(null);
  const [open, setOpen] = useState<Record<number, string>>({});

  const load = useCallback(() => api<{ documents: DocRow[] }>("/documents").then((d) => setDocs(d.documents)), [api]);
  useEffect(() => { load().catch(() => {}); }, [load]);

  const save = () => run(async () => {
    if (editing) await api(`/documents/${editing}`, { method: "PUT", json: { title, text: body } });
    else await api("/documents", { method: "POST", json: { title, text: body } });
    setTitle(""); setBody(""); setEditing(null);
    await load();
  }, "Knowledge saved. New answers will use it.");

  type UploadRow = { name: string; state: "waiting" | "reading" | "saving" | "done" | "skipped" | "error"; detail?: string };
  const [uploads, setUploads] = useState<UploadRow[]>([]);
  const [dragging, setDragging] = useState(false);
  const setRow = (i: number, row: Partial<UploadRow>) => setUploads((u) => u.map((r, n) => (n === i ? { ...r, ...row } : r)));

  /** Save documents one request at a time (keeps each Worker request small and fast). */
  async function saveDocs(docs: { title: string; text: string }[], source: string) {
    let added = 0;
    let skipped = 0;
    for (const d of docs) {
      const r = await api<{ duplicate?: boolean }>("/documents", { method: "POST", json: { ...d, source } });
      if (r.duplicate) skipped++;
      else added++;
    }
    return { added, skipped };
  }

  const upload = (files: FileList | File[] | null) => {
    const list = Array.from(files || []);
    if (!list.length) return;
    setUploads(list.map((f) => ({ name: f.name, state: "waiting" })));
    return run(async () => {
      const { extractText, splitIntoDocuments, titleFromFile } = await import("../../lib/extract");
      let ok = 0;
      for (const [i, f] of list.entries()) {
        try {
          setRow(i, { state: "reading" });
          const text = await extractText(f);
          const docs = splitIntoDocuments(titleFromFile(f.name), text);
          setRow(i, { state: "saving", detail: `${text.length.toLocaleString()} characters${docs.length > 1 ? ` in ${docs.length} parts` : ""}` });
          const r = await saveDocs(docs, "upload");
          setRow(i, r.added ? { state: "done" } : { state: "skipped", detail: "already in the library" });
          ok += r.added ? 1 : 0;
          await load();
        } catch (e) {
          setRow(i, { state: "error", detail: (e as Error).name === "ExtractError" ? "this file " + (e as Error).message : (e as Error).message });
        }
      }
      if (!ok && list.length) throw new Error("No new documents were added. See the upload list for details.");
    }, `Uploaded. New answers will use these documents.`);
  };

  const importJson = (file?: File) => run(async () => {
    if (!file) return;
    if (file.size > 6_000_000) throw new Error("Choose a JSON file smaller than 6 MB.");
    const r = await saveDocs(parseKnowledge(await file.text()), "import");
    await load();
    setTimeout(() => alert(`Imported ${r.added} documents; skipped ${r.skipped} duplicates.`));
  });

  const startEdit = (id: number) => run(async () => {
    const d = await api<{ title: string; text: string }>(`/documents/${id}`);
    setEditing(id); setTitle(d.title); setBody(d.text);
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  const read = (id: number) => run(async () => {
    if (open[id] !== undefined) return setOpen((o) => Object.fromEntries(Object.entries(o).filter(([k]) => Number(k) !== id)));
    const d = await api<{ text: string }>(`/documents/${id}`);
    setOpen((o) => ({ ...o, [id]: d.text }));
  });

  const visible = docs.filter((d) => d.title.toLowerCase().includes(search.toLowerCase()));

  return (
    <section className="panel">
      <div className="eyebrow">THE FOUNDATION</div>
      <h1>Make it knowledgeable.</h1>
      <p className="intro">Everything here is shared by every visitor. The bot searches this library before answering and cites what it used.</p>
      <div className="knowledge-grid">
        <div>
          <div className="card">
            <h2>Upload documents</h2>
            <label
              className={dragging ? "dropzone dragging" : "dropzone"}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); if (!busy) upload(e.dataTransfer.files); }}
            >
              <UploadIcon size={28} />
              <strong>Drop PDF or Word files here</strong>
              <span>or click to choose · PDF, DOCX, TXT, MD · up to 25 MB each</span>
              <input type="file" accept={".pdf,.docx,.txt,.md"} multiple disabled={busy} onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
            </label>
            {uploads.length > 0 && (
              <ul className="upload-list">
                {uploads.map((u, i) => (
                  <li key={i} className={"upload-" + u.state}>
                    <FileText size={16} />
                    <span className="upload-name">{u.name}</span>
                    <span className="upload-state">
                      {{ waiting: "Waiting", reading: "Reading…", saving: "Saving…", done: "Added", skipped: "Skipped", error: "Failed" }[u.state]}
                      {u.detail && <small> · {u.detail}</small>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <small className="muted">Scanned PDFs (photos of pages) have no selectable text and can&apos;t be read. Long documents are split into parts automatically.</small>
          </div>
          <div className="card">
            <h2>{editing ? "Edit document" : "Or paste text"}</h2>
            <label>Title<input value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Course FAQ, Product guide" /></label>
            <label>Content<textarea rows={7} value={body} maxLength={80000} onChange={(e) => setBody(e.target.value)} placeholder="Paste trusted information…" /></label>
            <button className="primary" onClick={save} disabled={busy || !title.trim() || !body.trim()}><Plus size={17} />{editing ? "Save changes" : "Add document"}</button>
            {editing && <button className="text-button" onClick={() => { setEditing(null); setTitle(""); setBody(""); }}>Cancel editing</button>}
            <div className="upload">
              <label className="backup-import">Import knowledge backup (JSON)<input type="file" accept=".json" disabled={busy} onChange={(e) => { importJson(e.target.files?.[0]); e.target.value = ""; }} /></label>
            </div>
          </div>
        </div>
        <div>
          <div className="section-heading">
            <h2>Library <span>{docs.length}</span></h2>
            <button className="text-button" disabled={!docs.length || busy} onClick={() => run(async () => download("grounded-knowledge.json", await api("/documents/export")))}><Download size={16} />Export</button>
          </div>
          <label>Filter by title<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search titles" /></label>
          {!docs.length && <div className="empty-library"><BookOpen size={30} /><h3>A fresh start.</h3><p>Add your first document, or upload files.</p></div>}
          {visible.map((d) => (
            <div className="doc" key={d.id}>
              <FileText size={20} />
              <div>
                <strong>{d.title}</strong>
                <small>{d.chars.toLocaleString()} characters · {d.source === "feedback" ? "learned from feedback" : d.source === "upload" ? "uploaded file" : d.source}</small>
                <button className="text-button" onClick={() => read(d.id)}>{open[d.id] !== undefined ? "Hide" : "Read"}</button>
                {open[d.id] !== undefined && <p>{open[d.id]}</p>}
              </div>
              <button className="text-button" disabled={busy} onClick={() => startEdit(d.id)}>Edit</button>
              <button className="icon-button" aria-label={"Delete " + d.title} disabled={busy} onClick={() => confirm(`Delete "${d.title}"?`) && run(async () => { await api(`/documents/${d.id}`, { method: "DELETE" }); await load(); }, "Deleted.")}><Trash2 size={16} /></button>
            </div>
          ))}
        </div>
      </div>
      <div className="card retrieval-lab">
        <h2>Test knowledge search</h2>
        <p className="muted">See which excerpts the bot would read for a question. No AI call is made.</p>
        <form onSubmit={(e) => { e.preventDefault(); run(async () => setProbeResults((await api<{ sources: Source[] }>(`/search?q=${encodeURIComponent(probe)}`)).sources)); }}>
          <label>Question<input value={probe} maxLength={4000} onChange={(e) => setProbe(e.target.value)} placeholder="Which information should the bot find?" /></label>
          <button className="secondary" disabled={!probe.trim() || busy}>Search</button>
        </form>
        {probeResults && !probeResults.length && <p>No matching excerpts. Add knowledge that covers this, or try other words.</p>}
        {probeResults?.map((r) => <details className="source" key={r.id}><summary>[{r.id}] {r.title}</summary><p>{r.text}</p></details>)}
      </div>
    </section>
  );
}

// ---------------- Accuracy lab ----------------

function Lab({ api, run, busy, token }: { api: Api; run: Run; busy: boolean; token: string }) {
  const [tests, setTests] = useState<Test[]>([]);
  const [results, setResults] = useState<Record<number, Result>>({});
  const [q, setQ] = useState("");
  const [a, setA] = useState("");
  const [running, setRunning] = useState(false);

  const load = useCallback(() => api<{ tests: Test[] }>("/tests").then((d) => setTests(d.tests)), [api]);
  useEffect(() => { load().catch(() => {}); }, [load]);

  async function evaluate() {
    setRunning(true);
    setResults({});
    for (const t of tests) {
      try {
        const r = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ question: t.question }),
        });
        const data = (await r.json()) as { answer?: string; error?: string };
        setResults((rs) => ({ ...rs, [t.id]: { id: t.id, answer: data.answer || "", error: r.ok ? undefined : data.error } }));
        if (!r.ok) break;
      } catch (e) {
        setResults((rs) => ({ ...rs, [t.id]: { id: t.id, answer: "", error: (e as Error).message } }));
        break;
      }
    }
    setRunning(false);
  }

  const list = Object.values(results);
  const reviewed = list.filter((r) => r.verdict !== undefined);
  const passes = reviewed.filter((r) => r.verdict).length;
  const verdict = (id: number, v: boolean) => setResults((rs) => ({ ...rs, [id]: { ...rs[id], verdict: v } }));

  return (
    <section className="panel">
      <div className="eyebrow">MEASURE. REVIEW. IMPROVE.</div>
      <h1>Trust is earned.</h1>
      <p className="intro">Run the saved questions after every change to the knowledge, and check each answer against what you expected.</p>
      <div className="metrics">
        <div><span>Test questions</span><strong>{tests.length}</strong></div>
        <div><span>Reviewed</span><strong>{reviewed.length}<small> / {list.filter((r) => !r.error).length}</small></strong></div>
        <div><span>Pass rate (reviewed)</span><strong>{reviewed.length ? Math.round((passes / reviewed.length) * 100) + "%" : "—"}</strong></div>
      </div>
      <div className="info">Include questions the bot should <em>not</em> be able to answer. The pass rate only describes the answers you reviewed in this run.</div>
      <div className="card">
        <h2>Add a test question</h2>
        <label>Question<input value={q} onChange={(e) => setQ(e.target.value)} maxLength={4000} /></label>
        <label>Expected answer<input value={a} onChange={(e) => setA(e.target.value)} maxLength={4000} /></label>
        <button className="secondary" disabled={busy || !q.trim() || !a.trim()} onClick={() => run(async () => { await api("/tests", { method: "POST", json: { question: q, expected: a } }); setQ(""); setA(""); await load(); })}>Add test</button>
      </div>
      <div className="suite-tools">
        <button className="secondary" disabled={!tests.length} onClick={() => download("grounded-test-suite.json", { tests: tests.map(({ question, expected }) => ({ question, expected })) })}>Export test suite</button>
        <label>Import test suite<input type="file" accept=".json" disabled={busy} onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) run(async () => { const r = await api<{ added: number; skipped: number }>("/tests/import", { method: "POST", json: parseCases(await f.text()) }); await load(); setTimeout(() => alert(`Imported ${r.added}; skipped ${r.skipped} duplicates.`)); });
        }} /></label>
      </div>
      <div className="section-heading">
        <h2>Test suite</h2>
        <div className="actions">
          <button className="text-button" disabled={!list.length || running} onClick={() => download("grounded-evaluation.json", { date: new Date().toISOString(), results: tests.map((t) => ({ ...t, ...results[t.id] })) })}><Download size={16} />Export results</button>
          <button className="primary" disabled={running || !tests.length} onClick={evaluate}><FlaskConical size={16} />{running ? "Running…" : "Run tests"}</button>
        </div>
      </div>
      {!tests.length && <p className="muted">No tests yet. Add one above, or use “Add as test” in the Improve tab.</p>}
      {tests.map((t) => {
        const r = results[t.id];
        return (
          <div className="test" key={t.id}>
            <div className="section-heading">
              <h3>{t.question}</h3>
              <button className="icon-button" aria-label="Delete test" disabled={busy || running} onClick={() => run(async () => { await api(`/tests/${t.id}`, { method: "DELETE" }); await load(); })}><Trash2 size={16} /></button>
            </div>
            <p><strong>Expected:</strong> {t.expected}</p>
            {r && (
              <>
                <p className="test-answer">{r.error || r.answer}</p>
                {!r.error && (
                  <div className="review">
                    <span>Your review</span>
                    <button className={r.verdict === true ? "selected-pass" : "secondary"} onClick={() => verdict(t.id, true)}><Check size={15} />Pass</button>
                    <button className={r.verdict === false ? "selected-fail" : "secondary"} onClick={() => verdict(t.id, false)}><X size={15} />Needs improvement</button>
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}
