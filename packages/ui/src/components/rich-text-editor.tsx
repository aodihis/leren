import { Image } from "@tiptap/extension-image";
import { TextAlign } from "@tiptap/extension-text-align";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import type { AnyExtension, ChainedCommands, Editor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Minus,
  Bold,
  Heading2,
  ImagePlus,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Quote,
  Strikethrough,
  Underline,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Toggle } from "./ui/toggle";

/**
 * The formatting that the editor offers: paragraphs, second-level headings, bold, italic,
 * underline, strike, lists, block quotes, dividers, alignment, links and resizable images by
 * address. Code blocks are left out, because email clients show them poorly.
 */
const BASE_EXTENSIONS = [
  Image.configure({
    inline: true,
    allowBase64: false,
    resize: {
      enabled: true,
      directions: [
        "top",
        "right",
        "bottom",
        "left",
        "top-left",
        "top-right",
        "bottom-left",
        "bottom-right",
      ],
      alwaysPreserveAspectRatio: false,
      minWidth: 24,
      minHeight: 24,
    },
  }),
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  StarterKit.configure({
    heading: { levels: [2] },
    code: false,
    codeBlock: false,
    link: { openOnClick: false, autolink: true, protocols: ["mailto"] },
  }),
];

/** One toggle of the toolbar: when it shows as pressed and the command it runs. */
interface Format {
  label: string;
  icon: LucideIcon;
  isActive: (editor: Editor) => boolean;
  toggle: (chain: ChainedCommands) => ChainedCommands;
}

/** A toggle for a mark or a node, which shows as pressed while the selection has it. */
function format(
  label: string,
  icon: LucideIcon,
  name: string,
  toggle: Format["toggle"],
  attributes?: Record<string, unknown>,
): Format {
  return { label, icon, isActive: (editor) => editor.isActive(name, attributes), toggle };
}

/** A toggle that aligns the selected paragraphs and headings. */
function alignment(label: string, icon: LucideIcon, value: string): Format {
  return {
    label,
    icon,
    isActive: (editor) => editor.isActive({ textAlign: value }),
    toggle: (chain) => chain.setTextAlign(value),
  };
}

const FORMATS: Format[] = [
  format("Bold", Bold, "bold", (chain) => chain.toggleBold()),
  format("Italic", Italic, "italic", (chain) => chain.toggleItalic()),
  format("Underline", Underline, "underline", (chain) => chain.toggleUnderline()),
  format("Strikethrough", Strikethrough, "strike", (chain) => chain.toggleStrike()),
  format("Heading", Heading2, "heading", (chain) => chain.toggleHeading({ level: 2 }), {
    level: 2,
  }),
  format("Bulleted list", List, "bulletList", (chain) => chain.toggleBulletList()),
  format("Numbered list", ListOrdered, "orderedList", (chain) => chain.toggleOrderedList()),
  format("Quote", Quote, "blockquote", (chain) => chain.toggleBlockquote()),
  alignment("Align left", AlignLeft, "left"),
  alignment("Align center", AlignCenter, "center"),
  alignment("Align right", AlignRight, "right"),
];

const CONTENT_CLASS =
  "min-h-40 px-3 py-2 text-body outline-none [&_a]:text-brand [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_h2]:text-title-sm [&_h2]:font-semibold [&_hr]:my-3 [&_hr]:border-border [&_img]:inline-block [&_img]:max-w-full [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-6";

/** Returns why an address is refused, or `null` to accept it. */
export type ValidateAddress = (kind: "link" | "image", address: string) => string | null;

interface RichTextEditorProps {
  /** The HTML that the editor starts with. Later changes are ignored, so reset it with a `key`. */
  defaultValue: string;
  onChange: (html: string) => void;
  /** Extensions added to the base formatting, such as a custom node. Keep the array stable. */
  extensions?: AnyExtension[];
  /** Checks a link or image address before it is set. Any address is accepted when unset. */
  validateAddress?: ValidateAddress | undefined;
  /** Controls added to the end of the toolbar, given the editor. */
  renderToolbarEnd?: (editor: Editor) => ReactNode;
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}

interface AddressFormProps {
  editor: Editor;
  validateAddress?: ValidateAddress | undefined;
  onDone: () => void;
}

/** Ends a popover form without submitting a form that contains the editor. */
function stopSubmit(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  event.stopPropagation();
}

/**
 * Sets or removes the link of the selection. An empty address removes it. The form is mounted only
 * while its popover is open, so it starts from the current link every time.
 */
function LinkForm({ editor, validateAddress, onDone }: AddressFormProps) {
  const [href, setHref] = useState(() => String(editor.getAttributes("link").href ?? ""));
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    stopSubmit(event);

    const address = href.trim();
    const chain = editor.chain().focus().extendMarkRange("link");

    if (!address) {
      chain.unsetLink().run();
      onDone();

      return;
    }

    const refused = validateAddress?.("link", address) ?? null;

    if (refused) {
      setError(refused);

      return;
    }

    chain.setLink({ href: address }).run();
    onDone();
  }

  return (
    <form className="space-y-2" onSubmit={handleSubmit}>
      <div className="flex gap-2">
        <Input
          aria-label="Link address"
          aria-invalid={error !== null}
          placeholder="https://example.com"
          value={href}
          onChange={(event) => setHref(event.target.value)}
        />
        <Button type="submit" size="sm">
          Apply
        </Button>
      </div>
      {error && <p className="text-body-sm text-danger">{error}</p>}
    </form>
  );
}

/** Reads a size that the user typed as whole pixels, or `undefined` when it is empty or not positive. */
function toPixels(value: string): number | undefined {
  const pixels = Number.parseInt(value, 10);

  return pixels > 0 ? pixels : undefined;
}

/**
 * Inserts an image by its address, at an optional width and height in pixels. The image is never
 * uploaded or embedded. Dragging an edge changes one side, and Shift keeps the proportions.
 */
function ImageForm({ editor, validateAddress, onDone }: AddressFormProps) {
  const [src, setSrc] = useState("");
  const [alt, setAlt] = useState("");
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    stopSubmit(event);

    const address = src.trim();

    const refused = address
      ? (validateAddress?.("image", address) ?? null)
      : "Enter an image address";

    if (refused) {
      setError(refused);

      return;
    }

    editor
      .chain()
      .focus()
      .setImage({ src: address, alt: alt.trim(), width: toPixels(width), height: toPixels(height) })
      .run();
    onDone();
  }

  return (
    <form className="space-y-2" onSubmit={handleSubmit}>
      <Input
        aria-label="Image address"
        aria-invalid={error !== null}
        placeholder="https://example.com/logo.png"
        value={src}
        onChange={(event) => setSrc(event.target.value)}
      />
      <Input
        aria-label="Image description"
        placeholder="Company logo"
        value={alt}
        onChange={(event) => setAlt(event.target.value)}
      />
      <div className="flex gap-2">
        <Input
          aria-label="Image width in pixels"
          type="number"
          min={1}
          placeholder="Width (px)"
          value={width}
          onChange={(event) => setWidth(event.target.value)}
        />
        <Input
          aria-label="Image height in pixels"
          type="number"
          min={1}
          placeholder="Height (px)"
          value={height}
          onChange={(event) => setHeight(event.target.value)}
        />
      </div>
      {error && <p className="text-body-sm text-danger">{error}</p>}
      <Button type="submit" size="sm">
        Insert image
      </Button>
    </form>
  );
}

interface AddressPopoverProps {
  trigger: ReactNode;
  renderForm: (onDone: () => void) => ReactNode;
}

/** A toolbar popover whose form is mounted only while it is open, so its state resets on close. */
function AddressPopover({ trigger, renderForm }: AddressPopoverProps) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent className="w-80">{open && renderForm(() => setOpen(false))}</PopoverContent>
    </Popover>
  );
}

interface ToolbarProps {
  editor: Editor;
  validateAddress?: ValidateAddress | undefined;
  end?: ReactNode;
}

function Toolbar({ editor, validateAddress, end }: ToolbarProps) {
  const active = useEditorState({
    editor,
    selector: ({ editor: current }): Record<string, boolean> =>
      Object.fromEntries([
        ...FORMATS.map((entry) => [entry.label, entry.isActive(current)]),
        ["Link", current.isActive("link")],
      ]),
  });

  return (
    <div role="toolbar" aria-label="Formatting" className="flex items-start gap-1 border-b p-1">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        {FORMATS.map(({ label, icon: Icon, toggle }) => (
          <Toggle
            key={label}
            size="sm"
            aria-label={label}
            pressed={Boolean(active[label])}
            onPressedChange={() => toggle(editor.chain().focus()).run()}
          >
            <Icon />
          </Toggle>
        ))}
        <AddressPopover
          trigger={
            <Toggle size="sm" aria-label="Link" pressed={Boolean(active.Link)}>
              <LinkIcon />
            </Toggle>
          }
          renderForm={(onDone) => (
            <LinkForm editor={editor} validateAddress={validateAddress} onDone={onDone} />
          )}
        />
        <AddressPopover
          trigger={
            <Button type="button" variant="ghost" size="sm" aria-label="Image">
              <ImagePlus />
            </Button>
          }
          renderForm={(onDone) => (
            <ImageForm editor={editor} validateAddress={validateAddress} onDone={onDone} />
          )}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Divider"
          onClick={() => editor.chain().focus().setHorizontalRule().run()}
        >
          <Minus />
        </Button>
      </div>
      {end && <div className="flex shrink-0 items-center gap-1">{end}</div>}
    </div>
  );
}

/**
 * A rich text editor that reads and writes HTML, built on Tiptap. It offers formatting that email
 * clients show reliably, and it reports every change as HTML through `onChange`.
 */
export function RichTextEditor({
  defaultValue,
  onChange,
  extensions,
  validateAddress,
  renderToolbarEnd,
  id,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
}: RichTextEditorProps) {
  const allExtensions = useMemo(() => [...BASE_EXTENSIONS, ...(extensions ?? [])], [extensions]);

  const editorProps = useMemo(() => {
    const attributes: Record<string, string> = {
      role: "textbox",
      "aria-multiline": "true",
      class: CONTENT_CLASS,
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
  }, [id, ariaLabel, ariaDescribedBy]);

  const editor = useEditor({
    extensions: allExtensions,
    content: defaultValue,
    onUpdate: ({ editor: current }) => onChange(current.getHTML()),
    editorProps,
  });

  return (
    <div
      className="rounded-md border bg-surface focus-within:border-brand focus-within:ring-3 focus-within:ring-brand-soft aria-invalid:border-danger"
      aria-invalid={ariaInvalid}
    >
      <Toolbar editor={editor} validateAddress={validateAddress} end={renderToolbarEnd?.(editor)} />
      <EditorContent editor={editor} />
    </div>
  );
}
