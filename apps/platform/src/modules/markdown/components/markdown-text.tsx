import Markdown from "react-markdown";
import type { Components } from "react-markdown";

const SUBHEADING_CLASS = "text-title-sm font-semibold";

const COMPONENTS: Components = {
  h1: ({ node: _node, ...props }) => <h1 className="text-title font-semibold" {...props} />,
  h2: ({ node: _node, ...props }) => <h2 className={SUBHEADING_CLASS} {...props} />,
  h3: ({ node: _node, ...props }) => <h3 className={SUBHEADING_CLASS} {...props} />,
  p: ({ node: _node, ...props }) => <p className="whitespace-pre-wrap" {...props} />,
  ul: ({ node: _node, ...props }) => <ul className="list-disc space-y-1.5 pl-6" {...props} />,
  ol: ({ node: _node, ...props }) => <ol className="list-decimal space-y-1.5 pl-6" {...props} />,
  strong: ({ node: _node, ...props }) => <strong className="font-semibold" {...props} />,
  a: ({ node: _node, ...props }) => (
    <a
      className="text-brand underline underline-offset-2"
      target="_blank"
      rel="noreferrer noopener"
      {...props}
    />
  ),
  code: ({ node: _node, ...props }) => (
    <code className="rounded bg-subtle px-1 py-0.5 font-mono text-[0.9em]" {...props} />
  ),
};

/**
 * Renders markdown text in the platform's type styles. React Markdown never renders raw HTML, so
 * the text cannot add markup of its own. An image shows as its alt text and is never loaded, so
 * viewing the text sends no request to another host.
 */
export function MarkdownText({ children }: { children: string }) {
  return (
    <Markdown components={COMPONENTS} disallowedElements={["img"]} unwrapDisallowed>
      {children}
    </Markdown>
  );
}
