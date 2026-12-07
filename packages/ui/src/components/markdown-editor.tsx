import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import type { ChainedCommands, Editor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { Bold, List, ListOrdered } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useMemo } from "react";

import { Toggle } from "./ui/toggle";

const EXTENSIONS = [StarterKit.configure({ link: { openOnClick: false } }), Markdown];

/** A toolbar toggle: the node or mark it controls and its command. */
interface Format {
  label: string;
  icon: LucideIcon;
  name: string;
  toggle: (chain: ChainedCommands) => ChainedCommands;
}

const FORMATS: Format[] = [
  { label: "Bold", icon: Bold, name: "bold", toggle: (chain) => chain.toggleBold() },
  {
    label: "Bulleted list",
    icon: List,
    name: "bulletList",
    toggle: (chain) => chain.toggleBulletList(),
  },
  {
    label: "Numbered list",
    icon: ListOrdered,
    name: "orderedList",
    toggle: (chain) => chain.toggleOrderedList(),
  },
];

const CONTENT_CLASS =
  "min-h-16 px-3 py-2 text-body outline-none [&_a]:text-brand [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_code]:rounded [&_code]:bg-subtle [&_code]:px-1 [&_h1]:text-title [&_h1]:font-semibold [&_h2]:text-title-sm [&_h2]:font-semibold [&_h3]:text-title-sm [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-6";

function Toolbar({ editor }: { editor: Editor }) {
  const active = useEditorState({
    editor,
    selector: ({ editor: current }): Record<string, boolean> =>
      Object.fromEntries(FORMATS.map(({ name }) => [name, current.isActive(name)])),
  });

  return (
    <div role="toolbar" aria-label="Formatting" className="flex items-center gap-1 border-b p-1">
      {FORMATS.map(({ label, icon: Icon, name, toggle }) => (
        <Toggle
          key={name}
          size="sm"
          aria-label={label}
          pressed={Boolean(active[name])}
          onPressedChange={() => toggle(editor.chain().focus()).run()}
        >
          <Icon />
        </Toggle>
      ))}
    </div>
  );
}

interface MarkdownEditorProps {
  defaultValue: string;
  onChange: (markdown: string) => void;
  onBlur?: () => void;
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}

/**
 * A rich text editor that reads and writes Markdown, built on Tiptap. Its toolbar offers bold
 * text, bulleted lists and numbered lists, and the schema keeps every other node and mark of the
 * starter kit, so stored Markdown loads without losing text. It reads `defaultValue` once.
 */
export function MarkdownEditor({
  defaultValue,
  onChange,
  onBlur,
  className,
  id,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
}: MarkdownEditorProps) {
  const editorProps = useMemo(() => {
    const attributes: Record<string, string> = {
      role: "textbox",
      "aria-multiline": "true",
      class: [CONTENT_CLASS, className].filter(Boolean).join(" "),
    };

    for (const [name, value] of [
      ["id", id],
      ["aria-label", ariaLabel],
      ["aria-describedby", ariaDescribedBy],
    ] as const) {
      if (value) {
        attributes[name] = value;
      }
    }

    return { attributes };
  }, [className, id, ariaLabel, ariaDescribedBy]);

  const editor = useEditor({
    extensions: EXTENSIONS,
    content: defaultValue,
    contentType: "markdown",
    onBlur: () => onBlur?.(),
    onUpdate: ({ editor: current }) => onChange(current.getMarkdown().trimEnd()),
    editorProps,
  });

  return (
    <div
      className="rounded-md border bg-surface focus-within:border-brand focus-within:ring-3 focus-within:ring-brand-soft aria-invalid:border-danger"
      aria-invalid={ariaInvalid}
    >
      <Toolbar editor={editor} />
      <EditorContent editor={editor} />
    </div>
  );
}
