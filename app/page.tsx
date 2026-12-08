"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MessageSquare, Send, Sparkles, RotateCcw, ThumbsUp, ThumbsDown, X, Download, GraduationCap, Lock, Globe } from "@/components/icons";

type Source = { id: number; title: string; text: string };
type Message = {
  role: "user" | "assistant";
  text: string;
  question?: string;
  sources?: Source[];
  grounded?: boolean;
  general?: boolean;
  rated?: "up" | "down";
  commenting?: boolean;
  comment?: string;
};
type Status = { botName: string; provider: string | null; documents: number };

export default function Home() {
  const [status, setStatus] = useState<Status | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then((s) => setStatus(s as Status))
      .catch(() => setStatus({ botName: "Grounded", provider: null, documents: 0 }));
  }, []);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  const ready = !!status && status.documents > 0;
  const name = status?.botName || "Grounded";

  async function send(question = input) {
    if (!question.trim() || busy) return;
    setError("");
    setInput("");
    setBusy(true);
    const history = messages.slice(-6).map((m) => ({ role: m.role, content: m.text }));
    setMessages((m) => [...m, { role: "user", text: question }]);
    try {
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, history }),
      });
      const data = (await r.json()) as { answer: string; sources: Source[]; grounded: boolean; general?: boolean; error?: string };
      if (!r.ok) throw new Error(data.error || "Could not get an answer.");
      setMessages((m) => [...m, { role: "assistant", text: data.answer, question, sources: data.sources, grounded: data.grounded, general: data.general }]);
    } catch (e) {
      setError((e as Error).message);
      setMessages((m) => m.slice(0, -1));
      setInput(question);
    } finally {
      setBusy(false);
    }
  }

  const patch = (i: number, p: Partial<Message>) => setMessages((ms) => ms.map((m, n) => (n === i ? { ...m, ...p } : m)));

  async function rate(i: number, kind: "up" | "down", comment?: string) {
    const m = messages[i];
    try {
      const r = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, question: m.question, answer: m.text, sources: m.sources, comment }),
      });
      if (!r.ok) throw new Error(((await r.json()) as { error?: string }).error || "Feedback failed.");
      patch(i, { rated: kind, commenting: false });
      setNotice(kind === "up" ? "Thanks! Glad that helped." : "Thanks — this goes to the review queue so the answer can be fixed.");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function exportChat() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ date: new Date().toISOString(), messages }, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "chat.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="shell">
      <aside>
        <Link className="brand" href="/" prefetch={false}>
          <span className="brand-icon"><Sparkles size={21} /></span>
          {name.toLowerCase()}<span className="brand-period">.</span>
        </Link>
        <div className="workspace">ASSISTANT</div>
        <nav>
          <button className="nav active"><MessageSquare size={19} />Chat</button>
        </nav>
        <div className="side-bottom">
          <div className="tip">
            <GraduationCap size={20} />
            <strong>Help it learn.</strong>
            <p>Rate answers with 👍 or 👎. Flagged answers are reviewed and turned into better knowledge.</p>
          </div>
          <a className="profile" href="/admin"><span><Lock size={15} /></span><div>Admin<small>Manage knowledge</small></div></a>
        </div>
      </aside>
      <main>
        <header>
          <div>Chat<span className="slash">/</span><span className="muted">{name}</span></div>
          <span className="status">
            {!status ? "Connecting…" : !status.provider ? "AI setup needed" : `${status.documents} source${status.documents === 1 ? "" : "s"}`}
          </span>
        </header>
        <div className="content">
          {notice && <div className="notice" role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice("")}><X size={16} /></button></div>}
          {error && <div className="error" role="alert">{error}<button aria-label="Dismiss" onClick={() => setError("")}><X size={16} /></button></div>}
          <div className="chat">
            <div className="chat-tools">
              <span className="eyebrow">ANSWERS FROM CHECKED SOURCES</span>
              <button className="text-button" disabled={!messages.length} onClick={exportChat}><Download size={15} />Export</button>
              <button className="text-button" disabled={busy || !messages.length} onClick={() => { setMessages([]); setInput(""); setError(""); }}><RotateCcw size={15} />New chat</button>
            </div>
            {messages.length === 0 ? (
              <div className="welcome">
                <span className="hero-icon"><Sparkles size={32} /></span>
                <div className="eyebrow">ASK ME ANYTHING IN MY KNOWLEDGE BASE</div>
                <h1>Real answers.<br /><span>With sources you can check.</span></h1>
                <p>I answer from my knowledge base and cite where each fact came from.<br className="desktop" /> For anything else, I&apos;ll give a general AI answer and label it clearly.</p>
                {status && !ready && <p className="muted"><br />The knowledge base is empty right now. The owner can add documents from the <a href="/admin"><u>admin page</u></a>.</p>}
                {ready && (
                  <div className="suggestions">
                    {["What can you help me with?", "Give me a quick overview of what you know."].map((s) => (
                      <button key={s} onClick={() => send(s)} disabled={busy}><MessageSquare size={18} />{s}</button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="messages" aria-live="polite">
                {messages.map((m, i) => (
                  <article key={i} className={m.role === "user" ? "message user" : "message"}>
                    <div className="message-label">{m.role === "user" ? "You" : name}</div>
                    {m.general && <div className="general-badge"><Globe size={14} />General AI answer · not from checked sources</div>}
                    <div className="message-text">{m.text}</div>
                    {m.sources && m.sources.length > 0 && (
                      <details>
                        <summary>{m.sources.length} source excerpt{m.sources.length === 1 ? "" : "s"}</summary>
                        {m.sources.map((s) => <div className="source" key={s.id}><strong>[{s.id}] {s.title}</strong><p>{s.text}</p></div>)}
                      </details>
                    )}
                    {m.role === "assistant" && (m.grounded || m.general) && (
                      <div className="rate">
                        {m.rated ? (
                          <span className="muted">{m.rated === "up" ? "You found this helpful." : "Flagged for review."}</span>
                        ) : (
                          <>
                            <span className="muted">Was this right?</span>
                            <button className="icon-button" aria-label="Helpful" onClick={() => rate(i, "up")}><ThumbsUp size={16} /></button>
                            <button className="icon-button" aria-label="Not helpful" onClick={() => patch(i, { commenting: !m.commenting })}><ThumbsDown size={16} /></button>
                          </>
                        )}
                      </div>
                    )}
                    {m.commenting && !m.rated && (
                      <div className="comment-box">
                        <label>What was wrong? If you know the right answer, add it (optional).
                          <textarea rows={3} maxLength={4000} value={m.comment || ""} onChange={(e) => patch(i, { comment: e.target.value })} />
                        </label>
                        <button className="secondary" onClick={() => rate(i, "down", m.comment)}>Send feedback</button>
                      </div>
                    )}
                  </article>
                ))}
                {busy && <div className="thinking">Thinking… this can take up to 30 seconds.</div>}
                <div ref={bottom} />
              </div>
            )}
            <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
              <textarea
                aria-label="Your question"
                placeholder={ready ? "Ask a question…" : "Waiting for knowledge…"}
                value={input}
                maxLength={4000}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                disabled={!ready || busy}
              />
              <div className="composer-bottom">
                <span>Questions and ratings may be reviewed to improve answers.</span>
                <button aria-label="Send question" className="send" disabled={!input.trim() || !ready || busy}><Send size={18} /></button>
              </div>
            </form>
            <p className="footnote">Answers can be wrong. Check the cited sources before relying on them.</p>
          </div>
        </div>
      </main>
    </div>
  );
}
