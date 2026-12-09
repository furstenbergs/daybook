import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import plaintext from 'highlight.js/lib/languages/plaintext';
import powershell from 'highlight.js/lib/languages/powershell';
import python from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import MarkdownIt from 'markdown-it';
import i18n from '../i18n';

// Safe Markdown (SPEC N-1): raw HTML is disabled (escaped) and markdown-it's
// validateLink rejects javascript:/vbscript:/data: URLs. highlight.js escapes
// code it highlights. #tags render as links to a tag search (TG-1); fenced
// code gets syntax highlighting and a copy button. Clicks on both are handled
// once, globally, in App (data-tag / data-copy).

// A DevOps-leaning set of languages keeps the bundle small (core + 15).
for (const [name, lang] of Object.entries({
  bash,
  css,
  diff,
  dockerfile,
  go,
  ini,
  javascript,
  json,
  plaintext,
  powershell,
  python,
  sql,
  typescript,
  xml,
  yaml,
})) {
  hljs.registerLanguage(name, lang);
}
hljs.registerAliases(['sh', 'shell', 'zsh', 'console'], { languageName: 'bash' });
hljs.registerAliases(['ts', 'tsx'], { languageName: 'typescript' });
hljs.registerAliases(['js', 'jsx'], { languageName: 'javascript' });
hljs.registerAliases(['yml'], { languageName: 'yaml' });
hljs.registerAliases(['html', 'svg'], { languageName: 'xml' });
hljs.registerAliases(['toml', 'conf', 'hcl', 'tf'], { languageName: 'ini' });
hljs.registerAliases(['ps', 'ps1'], { languageName: 'powershell' });
hljs.registerAliases(['py'], { languageName: 'python' });
hljs.registerAliases(['text', 'txt'], { languageName: 'plaintext' });

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  typographer: false,
  highlight: (code, lang) => {
    const language = lang && hljs.getLanguage(lang) ? lang : 'plaintext';
    return hljs.highlight(code, { language, ignoreIllegals: true }).value;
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
