// The editor schema shared by browser and server. The server needs it to convert between the
// collaborative Yjs state and HTML (for the document list, export, AI and file import).
import StarterKit from "@tiptap/starter-kit";

export const editorExtensions = [
  StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false }, undoRedo: false }),
];
export const YJS_FIELD = "default"; // the Y.XmlFragment the TipTap Collaboration extension binds to
