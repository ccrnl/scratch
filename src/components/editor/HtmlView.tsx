import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { Marked } from "marked";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";

export const HTML_EDIT_EVENT = "scratch:html-edit";

const FORBIDDEN_TAGS = [
  "style", "form", "input", "button", "textarea", "select", "iframe",
  "object", "embed", "link", "meta", "base",
];

// Dedicated instance: @tiptap/markdown registers its tokenizers on the global one
const htmlMarkdown = new Marked();

const CONTAINER_TAGS =
  "div|section|article|aside|center|details|main|header|footer|figure";
const CONTAINER_OPEN_RE = new RegExp(`(<(?:${CONTAINER_TAGS})\\b[^>]*>)`, "gi");
const CONTAINER_CLOSE_RE = new RegExp(`(</(?:${CONTAINER_TAGS})>)`, "gi");

/**
 * Render markdown written inside HTML containers. Blank lines around container
 * tags make the content parse as markdown, as GitHub does.
 */
function renderMarkdownInHtml(html: string): string {
  const spaced = html
    .replace(CONTAINER_OPEN_RE, "$1\n\n")
    .replace(CONTAINER_CLOSE_RE, "\n\n$1")
    .replace(/(<\/summary>)/gi, "$1\n\n");
  return htmlMarkdown.parse(spaced, { async: false });
}

function renderSanitized(
  container: HTMLElement,
  html: string,
  resolveSrc: (src: string) => string,
  withMarkdown: boolean,
) {
  const source = withMarkdown ? renderMarkdownInHtml(html) : html;
  const fragment =
    DOMPurify.sanitize(source, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: FORBIDDEN_TAGS,
      RETURN_DOM_FRAGMENT: true,
    }) ?? document.createDocumentFragment();
  fragment.querySelectorAll("img[src]").forEach((img) => {
    img.setAttribute("src", resolveSrc(img.getAttribute("src") ?? ""));
  });
  container.replaceChildren(fragment);
}

const isComment = (html: string) => /^\s*<!--/.test(html);

function useSanitizedHtml<T extends HTMLElement>(
  html: string,
  resolveSrc: (src: string) => string,
  enabled: boolean,
  withMarkdown: boolean,
) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    if (!enabled || !ref.current) return;
    renderSanitized(ref.current, html, resolveSrc, withMarkdown);
  }, [html, resolveSrc, enabled, withMarkdown]);
  return ref;
}

function useEditRequest(onEdit: () => void) {
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.addEventListener(HTML_EDIT_EVENT, onEdit);
    return () => node.removeEventListener(HTML_EDIT_EVENT, onEdit);
  }, [onEdit]);
  return ref;
}

interface SourceEditorProps {
  initialHtml: string;
  inline: boolean;
  onSubmit: (html: string) => void;
  onCancel: () => void;
}

const SourceEditor = ({
  initialHtml,
  inline,
  onSubmit,
  onCancel,
}: SourceEditorProps) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(initialHtml);
  const done = useRef(false);

  useEffect(() => {
    requestAnimationFrame(() => ref.current?.focus());
  }, []);

  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commit) onSubmit(value);
    else onCancel();
  };

  return (
    <textarea
      ref={ref}
      value={value}
      rows={inline ? 1 : Math.min(Math.max(value.split("\n").length, 3), 16)}
      spellCheck={false}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          finish(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          finish(false);
        } else if (e.key === "Tab") {
          e.stopPropagation();
        }
      }}
      className={
        inline
          ? "html-source html-source-inline"
          : "html-source w-full resize-y"
      }
    />
  );
};

function useHtmlNode({ node, updateAttributes, deleteNode, extension }: NodeViewProps) {
  const [editing, setEditing] = useState(false);
  const html = String(node.attrs.html ?? "");
  const resolveSrc = extension.options.resolveSrc as (src: string) => string;

  const startEditing = useCallback(() => setEditing(true), []);
  const submit = useCallback(
    (next: string) => {
      setEditing(false);
      const trimmed = next.trim();
      if (!trimmed) deleteNode();
      else if (trimmed !== html) updateAttributes({ html: trimmed });
    },
    [html, updateAttributes, deleteNode],
  );
  const cancel = useCallback(() => setEditing(false), []);

  return { editing, html, resolveSrc, startEditing, submit, cancel };
}

export const HtmlBlockView = (props: NodeViewProps) => {
  const { editing, html, resolveSrc, startEditing, submit, cancel } =
    useHtmlNode(props);
  const comment = isComment(html);
  const contentRef = useSanitizedHtml<HTMLDivElement>(
    html,
    resolveSrc,
    !editing && !comment,
    true,
  );
  const wrapperRef = useEditRequest(startEditing);

  return (
    <NodeViewWrapper
      ref={wrapperRef}
      className={`html-embed${props.selected ? " is-selected" : ""}`}
      contentEditable={false}
      onDoubleClick={startEditing}
    >
      {editing ? (
        <SourceEditor
          initialHtml={html}
          inline={false}
          onSubmit={submit}
          onCancel={cancel}
        />
      ) : comment ? (
        <div className="html-comment">{html}</div>
      ) : (
        <div ref={contentRef} className="html-embed-content" />
      )}
    </NodeViewWrapper>
  );
};

export const HtmlInlineView = (props: NodeViewProps) => {
  const { editing, html, resolveSrc, startEditing, submit, cancel } =
    useHtmlNode(props);
  const comment = isComment(html);
  const contentRef = useSanitizedHtml<HTMLSpanElement>(
    html,
    resolveSrc,
    !editing && !comment,
    false,
  );
  const wrapperRef = useEditRequest(startEditing);

  return (
    <NodeViewWrapper
      as="span"
      ref={wrapperRef}
      className={`html-inline${props.selected ? " is-selected" : ""}`}
      contentEditable={false}
      onDoubleClick={startEditing}
    >
      {editing ? (
        <SourceEditor
          initialHtml={html}
          inline
          onSubmit={submit}
          onCancel={cancel}
        />
      ) : comment ? (
        <span className="html-comment">{html}</span>
      ) : (
        <span
          ref={contentRef}
          className="html-inline-content"
        />
      )}
    </NodeViewWrapper>
  );
};
