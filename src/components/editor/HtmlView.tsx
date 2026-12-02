import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";

export const HTML_EDIT_EVENT = "scratch:html-edit";

const FORBIDDEN_TAGS = [
  "style", "form", "input", "button", "textarea", "select", "iframe",
  "object", "embed", "link", "meta", "base",
];

function renderSanitized(
  container: HTMLElement,
  html: string,
  resolveSrc: (src: string) => string,
) {
  const fragment =
    DOMPurify.sanitize(html, {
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
) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    if (!enabled || !ref.current) return;
    renderSanitized(ref.current, html, resolveSrc);
  }, [html, resolveSrc, enabled]);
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
  const contentRef = useSanitizedHtml<HTMLDivElement>(html, resolveSrc, !editing && !comment);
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
  const contentRef = useSanitizedHtml<HTMLSpanElement>(html, resolveSrc, !editing && !comment);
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
