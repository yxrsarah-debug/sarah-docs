import { describe, it, expect } from "vitest";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Node } from "@tiptap/pm/model";
import { findText } from "../src/suggestions.ts";

// Text anchoring must work across formatting boundaries (bold mid-phrase) and map to exact doc positions.
const schema = getSchema([StarterKit]);
const doc = Node.fromJSON(schema, {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Plan" }] },
    { type: "paragraph", content: [
      { type: "text", text: "We will " },
      { type: "text", text: "ship the beta", marks: [{ type: "bold" }] },
      { type: "text", text: " in March." },
    ] },
  ],
});

describe("findText (suggestion anchoring)", () => {
  it("finds text that spans differently formatted runs", () => {
    const r = findText(doc, "will ship the beta in");
    expect(r).not.toBeNull();
    expect(doc.textBetween(r!.from, r!.to)).toBe("will ship the beta in");
  });

  it("returns null for text that isn't there or spans two blocks", () => {
    expect(findText(doc, "ship the alpha")).toBeNull();
    expect(findText(doc, "PlanWe")).toBeNull();
  });
});
