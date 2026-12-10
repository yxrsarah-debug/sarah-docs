import { useEditorState, type Editor } from "@tiptap/react";

export function Toolbar({ editor, children }: { editor: Editor; children?: React.ReactNode }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"),
      h1: e.isActive("heading", { level: 1 }), h2: e.isActive("heading", { level: 2 }), h3: e.isActive("heading", { level: 3 }),
      bullet: e.isActive("bulletList"), ordered: e.isActive("orderedList"),
      canUndo: e.can().undo(), canRedo: e.can().redo(),
    }),
  });
  const c = () => editor.chain().focus();
  const block = s.h1 ? "h1" : s.h2 ? "h2" : s.h3 ? "h3" : "p";

  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      <Btn label="Undo (⌘Z)" onClick={() => c().undo().run()} disabled={!s.canUndo}>↶</Btn>
      <Btn label="Redo (⌘⇧Z)" onClick={() => c().redo().run()} disabled={!s.canRedo}>↷</Btn>
      <span className="sep" />
      <select
        aria-label="Text style"
        value={block}
        onChange={(e) => {
          const v = e.target.value;
          v === "p" ? c().setParagraph().run() : c().setHeading({ level: Number(v[1]) as 1 | 2 | 3 }).run();
        }}
      >
        <option value="p">Normal text</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
      </select>
      <span className="sep" />
      <Btn label="Bold (⌘B)" active={s.bold} onClick={() => c().toggleBold().run()}><b>B</b></Btn>
      <Btn label="Italic (⌘I)" active={s.italic} onClick={() => c().toggleItalic().run()}><i>I</i></Btn>
      <Btn label="Underline (⌘U)" active={s.underline} onClick={() => c().toggleUnderline().run()}><u>U</u></Btn>
      <span className="sep" />
      <Btn label="Bulleted list" active={s.bullet} onClick={() => c().toggleBulletList().run()}>• List</Btn>
      <Btn label="Numbered list" active={s.ordered} onClick={() => c().toggleOrderedList().run()}>1. List</Btn>
      {children && <><span className="sep" />{children}</>}
    </div>
  );
}

function Btn({ label, active, disabled, onClick, children }: {
  label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode;
}) {
  return (
    <button type="button" className={`tool ${active ? "on" : ""}`} title={label} aria-label={label} aria-pressed={active}
      disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {children}
    </button>
  );
}
