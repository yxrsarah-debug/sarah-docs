// Real-time collaboration: a Hocuspocus (Yjs) server attached to the same Express HTTP server.
// - Auth: the same mock user id the REST API uses, checked per document on connect.
// - Viewers get read-only connections, so a tampered client still can't change the document.
// - Persistence: the Yjs state (lossless CRDT history) is stored in SQLite, alongside a sanitized
//   HTML snapshot that the rest of the app (list, export, AI review, summaries) keeps reading.
import type { Server as HttpServer, IncomingMessage } from "node:http";
import { WebSocketServer } from "ws";
import * as Y from "yjs";
import { Hocuspocus } from "@hocuspocus/server";
import { TiptapTransformer } from "@hocuspocus/transformer";
import { generateHTML, generateJSON } from "@tiptap/html/server";
import type { Repo } from "./db.ts";
import { sanitize } from "./content.ts";
import { editorExtensions, YJS_FIELD } from "./schema.ts";

export const COLLAB_PATH = "/collab";
const transformer = TiptapTransformer.extensions(editorExtensions);
const docIdFrom = (name: string) => Number(/^doc-(\d+)$/.exec(name)?.[1] ?? NaN);

export const htmlToYdoc = (html: string) => transformer.toYdoc(generateJSON(html || "<p></p>", editorExtensions), YJS_FIELD);
export const ydocToHtml = (doc: Y.Doc) => sanitize(generateHTML(transformer.fromYdoc(doc, YJS_FIELD), editorExtensions));

export function createCollab(repo: Repo, opts: { debounce?: number } = {}) {
  const hocuspocus = new Hocuspocus({
    debounce: opts.debounce ?? 1500, // persist after 1.5s of quiet…
    maxDebounce: 10_000, // …but at least every 10s during continuous typing

    async onAuthenticate({ token, documentName, connectionConfig }) {
      const userId = Number(token);
      const user = repo.userById(userId);
      const role = user ? repo.roleFor(docIdFrom(documentName), userId) : null;
      if (!user || !role) throw new Error("Not allowed");
      connectionConfig.readOnly = role === "viewer";
      return { user, role };
    },

    async onLoadDocument({ document, documentName }) {
      const row = repo.getDoc(docIdFrom(documentName));
      if (!row) throw new Error("Not found");
      const seed = row.ydoc ? new Uint8Array(row.ydoc) : Y.encodeStateAsUpdate(htmlToYdoc(row.content));
      Y.applyUpdate(document, seed);
      return document;
    },

    async onStoreDocument({ document, documentName }) {
      repo.storeCollabState(docIdFrom(documentName), Y.encodeStateAsUpdate(document), ydocToHtml(document));
    },
  });

  return {
    hocuspocus,
    /** Live HTML if someone has the document open, so AI features see unsaved-to-disk edits. */
    liveHtml(docId: number) {
      const doc = hocuspocus.documents.get(`doc-${docId}`);
      return doc ? ydocToHtml(doc) : null;
    },
    isOpen: (docId: number) => hocuspocus.documents.has(`doc-${docId}`),
    attach(server: HttpServer) {
      const wss = new WebSocketServer({ noServer: true, maxPayload: 5 * 1024 * 1024 });
      server.on("upgrade", (req, socket, head) => {
        if (!req.url?.startsWith(COLLAB_PATH)) return socket.destroy();
        wss.handleUpgrade(req, socket, head, (ws) => {
          const conn = hocuspocus.handleConnection(ws, toFetchRequest(req));
          ws.on("message", (data: Buffer) => conn.handleMessage(new Uint8Array(data)));
          ws.on("close", (code, reason) => conn.handleClose({ code, reason: reason.toString() }));
          ws.on("error", () => ws.close());
        });
      });
    },
  };
}
export type Collab = ReturnType<typeof createCollab>;

function toFetchRequest(req: IncomingMessage) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  return new Request(`http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`, { headers });
}
