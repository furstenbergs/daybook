import MarkdownIt from 'markdown-it';

// Safe Markdown (SPEC N-1): raw HTML is disabled (escaped) and markdown-it's
// validateLink rejects javascript:/vbscript:/data: URLs. #tags render as chips.
// Syntax highlighting + copy button for code blocks arrive with M4.

const md = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: false });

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
  return `<span class="tag" data-tag="${name}">${md.utils.escapeHtml(t?.markup ?? '')}</span>`;
};

const defaultLink =
  md.renderer.rules.link_open ??
  ((tokens, idx, opts, _env, self) => self.renderToken(tokens, idx, opts));
md.renderer.rules.link_open = (tokens, idx, opts, env, self) => {
  tokens[idx]?.attrSet('target', '_blank');
  tokens[idx]?.attrSet('rel', 'noopener noreferrer');
  return defaultLink(tokens, idx, opts, env, self);
};

export function renderMarkdown(src: string): string {
  return md.render(src);
}

/** Single-line bodies (task titles): no surrounding <p>. */
export function renderInline(src: string): string {
  return md.renderInline(src);
}
