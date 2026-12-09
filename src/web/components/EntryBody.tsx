import { renderInline, renderMarkdown, useMarkdownVersion } from '../lib/markdown';

/** Renders an entry body as safe Markdown (single-line bodies stay inline). */
export function EntryBody({ body, className }: { body: string; className?: string }) {
  useMarkdownVersion();
  const multiline = body.includes('\n') || /^\s*([-*+]|\d+\.|>|```)/.test(body);
  return multiline ? (
    <div
      className={`md ${className ?? ''}`}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: markdown-it with html disabled
      dangerouslySetInnerHTML={{ __html: renderMarkdown(body) }}
    />
  ) : (
    <span
      className={`md md--inline ${className ?? ''}`}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: markdown-it with html disabled
      dangerouslySetInnerHTML={{ __html: renderInline(body) }}
    />
  );
}
