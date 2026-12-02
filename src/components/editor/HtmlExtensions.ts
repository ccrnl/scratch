import {
  Mark,
  Node,
  mergeAttributes,
  type Editor,
  type JSONContent,
  type MarkdownToken,
} from "@tiptap/core";
import { Lexer, Tokenizer, marked } from "marked";
import { NodeSelection } from "@tiptap/pm/state";
import { ReactNodeViewRenderer } from "@tiptap/react";
import {
  HTML_EDIT_EVENT,
  HtmlBlockView,
  HtmlInlineView,
} from "./HtmlView";

export interface HtmlOptions {
  resolveSrc: (src: string) => string;
}

const BLOCK_TAGS = new Set([
  "address", "article", "aside", "blockquote", "center", "details", "dialog",
  "dd", "div", "dl", "dt", "fieldset", "figcaption", "figure", "footer",
  "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main",
  "nav", "ol", "p", "picture", "pre", "section", "summary", "table", "tbody",
  "td", "tfoot", "th", "thead", "tr", "ul", "video",
]);

// Inline tags the editor already converts into native marks or nodes
const NATIVE_INLINE_TAGS = new Set([
  "b", "strong", "i", "em", "code", "s", "strike", "u", "kbd", "sub", "sup",
  "br",
]);

const VOID_TAGS = new Set(["area", "br", "hr", "img", "input", "wbr", "source"]);

const OPEN_TAG_RE = /^<([a-zA-Z][\w-]*)\b[^>]*>/;
const COMMENT_RE = /^<!--[\s\S]*?-->/;
const TAGS_ONLY_LINE_RE = /^(?:[ \t]*<[a-zA-Z/][^>]*>[ \t]*)+(?:\r?\n|$)/;

/** Length of the element starting at `src[0]`, through its matching close tag. */
function balancedLength(src: string, tag: string): number {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*?(/?)>`, "gi");
  let depth = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(src))) {
    if (match[2]) {
      if (depth === 0) return match[0].length;
      continue;
    }
    depth += match[1] ? -1 : 1;
    if (depth === 0) return match.index + match[0].length;
  }
  return -1;
}

function lineEnd(src: string, from: number): number {
  const newline = src.indexOf("\n", from);
  return newline === -1 ? src.length : newline + 1;
}

function untilBlankLine(src: string): number {
  const blank = src.search(/\r?\n[ \t]*\r?\n/);
  return blank === -1 ? src.length : blank + 1;
}

// Containers whose markdown content stays editable in the document
const CONTAINER_TAGS = new Set([
  "div", "section", "article", "aside", "center", "main", "header", "footer",
  "figure",
]);

const SAFE_ATTRIBUTES = new Set(["align", "style", "title", "dir", "lang"]);
const ATTRIBUTE_RE = /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

interface ContainerMatch {
  tag: string;
  attrs: string;
  inner: string;
  raw: string;
}

function matchContainer(src: string): ContainerMatch | undefined {
  const open = src.match(/^<([a-zA-Z][\w-]*)\b([^>]*)>/);
  if (!open) return undefined;
  const tag = open[1].toLowerCase();
  if (!CONTAINER_TAGS.has(tag) || open[0].endsWith("/>")) return undefined;

  const length = balancedLength(src, tag);
  if (length === -1) return undefined;
  const closeStart = src.lastIndexOf("</", length);
  return {
    tag,
    attrs: open[2].trim(),
    inner: src.slice(open[0].length, closeStart),
    raw: src.slice(0, lineEnd(src, length)),
  };
}

function safeAttributes(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const match of raw.matchAll(ATTRIBUTE_RE)) {
    const name = match[1].toLowerCase();
    if (!SAFE_ATTRIBUTES.has(name)) continue;
    result[name] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return result;
}

/**
 * Lex the inner markdown with an isolated lexer. marked shares one tokenizer
 * between lexers, so reusing the active lexer would redirect the outer one.
 */
function lexInnerMarkdown(inner: string) {
  return Lexer.lex(inner, { ...marked.defaults, tokenizer: new Tokenizer() });
}

function tokenizeBlockHtml(src: string): string | undefined {
  if (matchContainer(src)) return undefined;
  const comment = src.match(COMMENT_RE);
  if (comment) return src.slice(0, lineEnd(src, comment[0].length));

  const open = src.match(OPEN_TAG_RE);
  if (!open) return undefined;
  const tag = open[1].toLowerCase();

  if (BLOCK_TAGS.has(tag)) {
    if (VOID_TAGS.has(tag) || open[0].endsWith("/>")) {
      return src.slice(0, untilBlankLine(src));
    }
    const length = balancedLength(src, tag);
    if (length === -1) return src.slice(0, untilBlankLine(src));
    return src.slice(0, lineEnd(src, length));
  }

  if (TAGS_ONLY_LINE_RE.test(src)) return src.slice(0, untilBlankLine(src));
  return undefined;
}

const isNativeInline = (tag: string) => NATIVE_INLINE_TAGS.has(tag);

function tokenizeInlineHtml(src: string): string | undefined {
  const comment = src.match(COMMENT_RE);
  if (comment) return comment[0];

  const open = src.match(OPEN_TAG_RE);
  if (!open) return undefined;
  const tag = open[1].toLowerCase();
  if (isNativeInline(tag)) return undefined;
  if (VOID_TAGS.has(tag) || open[0].endsWith("/>")) return open[0];

  const length = balancedLength(src, tag);
  return length === -1 ? undefined : src.slice(0, length);
}

const htmlAttribute = (dataAttribute: string) => ({
  html: {
    default: "",
    parseHTML: (element: HTMLElement) =>
      element.getAttribute(dataAttribute) ?? "",
    rendered: false,
  },
});

function selectedHtmlNodeDom(
  editor: Editor,
  name: string,
): HTMLElement | null {
  const { selection } = editor.state;
  if (!(selection instanceof NodeSelection)) return null;
  if (selection.node.type.name !== name) return null;
  const dom = editor.view.nodeDOM(selection.from);
  return dom instanceof HTMLElement ? dom : null;
}

/** Raw HTML preserved verbatim in the markdown file, rendered sanitized. */
export const HtmlBlock = Node.create<HtmlOptions>({
  name: "htmlBlock",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addOptions() {
    return { resolveSrc: (src) => src };
  },

  addAttributes() {
    return htmlAttribute("data-html-block");
  },

  parseHTML() {
    return [{ tag: "div[data-html-block]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-html-block": node.attrs.html,
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(HtmlBlockView);
  },

  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const dom = selectedHtmlNodeDom(this.editor, this.name);
        if (!dom) return false;
        dom.dispatchEvent(new CustomEvent(HTML_EDIT_EVENT));
        return true;
      },
    };
  },

  markdownTokenName: "htmlBlock",

  markdownTokenizer: {
    name: "htmlBlock",
    level: "block" as const,
    start: (src: string) => src.search(/^[ \t]{0,3}</m),
    tokenize(src: string) {
      const raw = tokenizeBlockHtml(src);
      if (!raw) return undefined;
      return { type: "htmlBlock", raw, text: raw.replace(/\s+$/, "") };
    },
  },

  parseMarkdown(token: MarkdownToken, helpers) {
    return helpers.createNode("htmlBlock", { html: token.text ?? "" });
  },

  renderMarkdown(node: JSONContent) {
    return String(node.attrs?.html ?? "");
  },
});

/** HTML wrapper (div, section…) around markdown that stays editable. */
export const HtmlContainer = Node.create({
  name: "htmlContainer",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      tag: { default: "div", rendered: false },
      attrs: { default: "", rendered: false },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-html-container]" }];
  },

  renderHTML({ node }) {
    return [
      node.attrs.tag,
      {
        ...safeAttributes(node.attrs.attrs),
        class: "html-container",
        "data-html-container": "",
      },
      0,
    ];
  },

  markdownTokenName: "htmlContainer",

  markdownTokenizer: {
    name: "htmlContainer",
    level: "block" as const,
    start: (src: string) => src.search(/^[ \t]{0,3}</m),
    tokenize(src: string) {
      const container = matchContainer(src);
      if (!container) return undefined;
      return {
        type: "htmlContainer",
        raw: container.raw,
        tag: container.tag,
        attrs: container.attrs,
        tokens: lexInnerMarkdown(container.inner),
      };
    },
  },

  parseMarkdown(token: MarkdownToken, helpers) {
    const children = helpers.parseChildren(token.tokens ?? []);
    const content = Array.isArray(children) ? children : [children];
    return helpers.createNode(
      "htmlContainer",
      { tag: token.tag, attrs: token.attrs },
      content.length > 0 ? content : [helpers.createNode("paragraph")],
    );
  },

  renderMarkdown(node: JSONContent, helpers) {
    const { tag, attrs } = node.attrs ?? {};
    const open = attrs ? `<${tag} ${attrs}>` : `<${tag}>`;
    const body = node.content
      ? helpers.renderChildren(node.content, "\n\n")
      : "";
    return `${open}\n\n${body}\n\n</${tag}>`;
  },
});

/** Raw inline HTML the editor cannot represent natively (span, font, img…). */
export const HtmlInline = Node.create<HtmlOptions>({
  name: "htmlInline",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addOptions() {
    return { resolveSrc: (src) => src };
  },

  addAttributes() {
    return htmlAttribute("data-html-inline");
  },

  parseHTML() {
    return [{ tag: "span[data-html-inline]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-html-inline": node.attrs.html,
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(HtmlInlineView, { as: "span" });
  },

  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const dom = selectedHtmlNodeDom(this.editor, this.name);
        if (!dom) return false;
        dom.dispatchEvent(new CustomEvent(HTML_EDIT_EVENT));
        return true;
      },
    };
  },

  markdownTokenName: "htmlInline",

  markdownTokenizer: {
    name: "htmlInline",
    level: "inline" as const,
    start: (src: string) => src.indexOf("<"),
    tokenize(src: string) {
      const raw = tokenizeInlineHtml(src);
      if (!raw) return undefined;
      return { type: "htmlInline", raw, text: raw };
    },
  },

  parseMarkdown(token: MarkdownToken, helpers) {
    return helpers.createNode("htmlInline", { html: token.text ?? "" });
  },

  renderMarkdown(node: JSONContent) {
    return String(node.attrs?.html ?? "");
  },
});

function htmlTagMark(name: string, tag: string) {
  return Mark.create({
    name,
    parseHTML() {
      return [{ tag }];
    },
    renderHTML({ HTMLAttributes }) {
      return [tag, mergeAttributes(HTMLAttributes), 0];
    },
    renderMarkdown(node, helpers) {
      return `<${tag}>${helpers.renderChildren(node)}</${tag}>`;
    },
  });
}

export const Kbd = htmlTagMark("kbd", "kbd");
export const Subscript = htmlTagMark("subscript", "sub");
export const Superscript = htmlTagMark("superscript", "sup");
