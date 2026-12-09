import MarkdownIt from 'markdown-it';
import { useSyncExternalStore } from 'react';
import i18n from '../i18n';

// Safe Markdown (SPEC N-1): raw HTML is disabled (escaped) and markdown-it's
// validateLink rejects javascript:/vbscript:/data: URLs. highlight.js escapes
// code it highlights. #tags render as links to a tag search (TG-1); fenced
// code gets syntax highlighting and a copy button. Clicks on both are handled
// once, globally, in App (data-tag / data-copy).

// Syntax highlighting is loaded lazily: the first code block triggers the
// import; until it arrives code renders plain (escaped by markdown-it), then
// every EntryBody re-renders via useMarkdownVersion().
let highlighter: ((code: string, lang: string) => string) | null = null;
let loading = false;
let version = 0;
const listeners = new Set<() => void>();

function loadHighlighter() {
  if (loading) return;
  loading = true;
  void import('./highlight').then((m) => {
    highlighter = m.highlight;
    version += 1;
    for (const l of listeners) l();
  });
}

/** Re-render when the highlighter has loaded. */
export function useMarkdownVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
}

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  typographer: false,
  highlight: (code, lang) => {
    if (highlighter) return highlighter(code, lang);
    loadHighlighter();
    return '';
  },
});

const TAG = /^#([\p{L}\p{N}_-]*\p{L}[\p{L}\p{N}_-]*)/u;

md.inline.ruler.before('emphasis', 'tag', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x23 /* # */) return false;
  const prev = state.pos > 0 ? state.src[state.pos - 1] : ' ';
  if (prev && /[\p{L}\p{N}_&/#]/u.test(prev)) return false;
  const m = TAG.exec(state.src.slice(state.pos));
  if (!m) return false;
  if (!silent) {
    const token = state.push('tag', '', 0);
    token.content = (m[1] as string).toLowerCase();
    token.markup = m[0];
  }
  state.pos += m[0].length;
  return true;
});

md.renderer.rules.tag = (tokens, idx) => {
  const t = tokens[idx];
  const name = md.utils.escapeHtml(t?.content ?? '');
  const href = `/search?tags=${encodeURIComponent(t?.content ?? '')}`;
  return `<a class="tag" href="${md.utils.escapeHtml(href)}" data-tag="${name}">${md.utils.escapeHtml(t?.markup ?? '')}</a>`;
};

const defaultLink =
  md.renderer.rules.link_open ??
  ((tokens, idx, opts, _env, self) => self.renderToken(tokens, idx, opts));
md.renderer.rules.link_open = (tokens, idx, opts, env, self) => {
  tokens[idx]?.attrSet('target', '_blank');
  tokens[idx]?.attrSet('rel', 'noopener noreferrer');
  return defaultLink(tokens, idx, opts, env, self);
};

const defaultFence = md.renderer.rules.fence;
md.renderer.rules.fence = (tokens, idx, opts, env, self) => {
  const label = md.utils.escapeHtml(i18n.t('code.copy'));
  const inner = defaultFence ? defaultFence(tokens, idx, opts, env, self) : '';
  return `<div class="code"><button type="button" class="code__copy" data-copy aria-label="${label}">${label}</button>${inner}</div>`;
};

export function renderMarkdown(src: string): string {
  return md.render(src);
}

/** Single-line bodies (task titles): no surrounding <p>. */
export function renderInline(src: string): string {
  return md.renderInline(src);
}
