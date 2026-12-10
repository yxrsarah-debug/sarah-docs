// "Suggesting mode" rendering for AI review, as a ProseMirror plugin.
// Suggestions are anchored by their exact text, not by stored positions: positions go stale after any
// edit (or another collaborator's save), while text anchoring survives edits elsewhere in the doc.
// A suggestion whose text no longer exists is reported as "stale" so the UI can retire it.
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { Suggestion } from "./api.ts";

type PluginState = { items: Suggestion[]; activeId: number | null };
export const suggestionKey = new PluginKey<PluginState>("aiSuggestions");

/** Find `needle` inside a single textblock. Returns document positions, or null if absent. */
export function findText(doc: PMNode, needle: string): { from: number; to: number } | null {
  let found: { from: number; to: number } | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (!node.isTextblock) return true;
    // Map every character of the block's text to its document position (hard breaks count as "\n").
    let text = "";
    const map: number[] = [];
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (child.isText) for (let i = 0; i < child.text!.length; i++) { text += child.text![i]; map.push(start + i); }
      else { text += "\n"; map.push(start); }
    });
    const idx = text.indexOf(needle);
    if (idx >= 0) found = { from: map[idx], to: map[idx + needle.length - 1] + 1 };
    return false;
  });
  return found;
}

export function locate(state: EditorState, s: Suggestion) {
  return findText(state.doc, s.original);
}

export const AiSuggestions = Extension.create({
  name: "aiSuggestions",
  addProseMirrorPlugins() {
    return [
      new Plugin<PluginState>({
        key: suggestionKey,
        state: {
          init: () => ({ items: [], activeId: null }),
          apply: (tr, value) => ({ ...value, ...(tr.getMeta(suggestionKey) ?? {}) }),
        },
        props: {
          decorations(state) {
            const { items, activeId } = suggestionKey.getState(state)!;
            const decos: Decoration[] = [];
            for (const s of items) {
              if (s.status !== "pending") continue;
              const r = locate(state, s);
              if (!r) continue;
              const active = s.id === activeId ? " active" : "";
              decos.push(Decoration.inline(r.from, r.to, { class: `sugg-del${active}`, "data-sid": String(s.id) }));
              decos.push(
                Decoration.widget(r.to, () => {
                  const el = document.createElement("span");
                  el.className = `sugg-ins${active}`;
                  el.dataset.sid = String(s.id);
                  el.textContent = s.replacement;
                  el.contentEditable = "false";
                  return el;
                }, { key: `ins-${s.id}-${s.replacement}-${active}`, side: 1 }),
              );
            }
            return DecorationSet.create(state.doc, decos);
          },
        },
      }),
    ];
  },
});
