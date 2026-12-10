// Everything that turns untrusted input into stored document HTML lives here.
import sanitizeHtml from "sanitize-html";
import mammoth from "mammoth";
import { marked } from "marked";
import TurndownService from "turndown";

// Only the formatting the editor supports survives. Stored HTML is rendered for other users,
// so this is the XSS boundary — never store client HTML without passing through here.
const ALLOWED = {
  allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "s", "h1", "h2", "h3", "ul", "ol", "li", "blockquote", "code", "pre", "hr", "a"],
  allowedAttributes: { a: ["href", "target", "rel"] },
  allowedSchemes: ["http", "https", "mailto"],
};
export const sanitize = (html: string) => sanitizeHtml(html, ALLOWED);

export const SUPPORTED_UPLOADS = [".txt", ".md", ".docx"] as const;
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

export class UnsupportedFileError extends Error {}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Convert an uploaded file into { title, html } for a new document. */
export async function fileToDocument(filename: string, data: Buffer): Promise<{ title: string; html: string }> {
  const ext = filename.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";
  const title = filename.replace(/\.[^.]+$/, "").trim().slice(0, 200) || "Untitled";
  let html: string;
  if (ext === ".txt") {
    html = data
      .toString("utf8")
      .split(/\r?\n\s*\r?\n/) // blank line = new paragraph
      .map((p) => `<p>${escape(p).replace(/\r?\n/g, "<br>")}</p>`)
      .join("");
  } else if (ext === ".md") {
    html = await marked.parse(data.toString("utf8"));
  } else if (ext === ".docx") {
    html = (await mammoth.convertToHtml({ buffer: data })).value;
  } else {
    throw new UnsupportedFileError(`Unsupported file type "${ext || filename}". Use ${SUPPORTED_UPLOADS.join(", ")}.`);
  }
  return { title, html: sanitize(html) };
}

const turndown = new TurndownService({ headingStyle: "atx", bulletListMarker: "-" });
turndown.addRule("underline", { filter: ["u"], replacement: (c) => `<u>${c}</u>` });
export const toMarkdown = (html: string) => turndown.turndown(html);

/** Plain text with paragraph breaks, for sending documents to the AI. */
export const htmlToText = (html: string) =>
  sanitizeHtml(html.replace(/<\/(p|h[1-6]|li)>/g, "\n").replace(/<br\s*\/?>/g, "\n"), { allowedTags: [], allowedAttributes: {} })
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n").trim();
