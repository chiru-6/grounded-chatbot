// Browser-side text extraction for knowledge uploads (PDF, Word .docx, TXT, Markdown).
// Runs in the admin's browser so large files never hit the Worker's CPU limits.
import { LIMITS } from "./grounding.mjs";

export const ACCEPT = ".pdf,.docx,.txt,.md";
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export class ExtractError extends Error {
  name = "ExtractError";
}

/** Clean up extracted text: normalise spaces, drop empty runs of lines, join hyphenated line breaks. */
export function cleanText(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/ /g, " ")
    .replace(/(\w)-\n(\w)/g, "$1$2")
    .replace(/[ \t]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function pdfText(file: File) {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === "PasswordException") throw new ExtractError("is password-protected");
    throw new ExtractError("could not be opened as a PDF");
  }
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    let text = "";
    for (const item of content.items as { str?: string; hasEOL?: boolean }[]) {
      if (typeof item.str !== "string") continue;
      text += item.str + (item.hasEOL ? "\n" : " ");
    }
    pages.push(text);
    page.cleanup();
  }
  await task.destroy();
  return pages.join("\n\n");
}

async function docxText(file: File) {
  // @ts-expect-error -- the browser build ships without type declarations
  const mammoth = (await import("mammoth/mammoth.browser.js")).default as {
    extractRawText(input: { arrayBuffer: ArrayBuffer }): Promise<{ value: string }>;
  };
  try {
    return (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value;
  } catch {
    throw new ExtractError("could not be read as a Word .docx file");
  }
}

/** Extract plain text from a supported file. Throws ExtractError with a short reason. */
export async function extractText(file: File): Promise<string> {
  const ext = file.name.toLowerCase().split(".").pop();
  if (file.size > MAX_FILE_BYTES) throw new ExtractError("is larger than 25 MB");
  let raw: string;
  if (ext === "pdf") raw = await pdfText(file);
  else if (ext === "docx") raw = await docxText(file);
  else if (ext === "txt" || ext === "md") raw = await file.text();
  else if (ext === "doc") throw new ExtractError("is an old .doc file — open it in Word and save as .docx");
  else throw new ExtractError("is not a PDF, .docx, .txt or .md file");
  const text = cleanText(raw);
  if (!text) throw new ExtractError(ext === "pdf" ? "has no selectable text (it may be a scanned image)" : "is empty");
  return text;
}

/** Split long text into ≤80,000-character documents at paragraph boundaries. */
export function splitIntoDocuments(title: string, text: string, max = LIMITS.docText) {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n\n", max);
    if (cut < max / 2) cut = rest.lastIndexOf("\n", max);
    if (cut < max / 2) cut = rest.lastIndexOf(" ", max);
    if (cut < max / 2) cut = max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  const base = title.slice(0, LIMITS.title - 16);
  return parts.map((t, i) => ({ title: parts.length > 1 ? `${base} (part ${i + 1} of ${parts.length})` : base, text: t }));
}

/** Title from a file name: drop the extension, turn _ and - into spaces. */
export function titleFromFile(name: string) {
  return name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, LIMITS.title) || "Untitled";
}
