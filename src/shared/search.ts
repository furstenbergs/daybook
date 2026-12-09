// Turns what the user typed into a safe FTS5 query (SPEC S-1, M4).
// - Words are quoted, so FTS5 syntax (AND, OR, NOT, NEAR, -, :, *, ^, parentheses)
//   is always treated as text, never as operators.
// - The last word is prefix-matched ("rd" finds "rds"); DECISIONS.md #7.
// - "#word" becomes a tag filter instead of a text term.
// Diacritic folding (Müller ↔ Muller) is done by the tokenizer
// (unicode61 remove_diacritics 2), on both the index and the query.

export type ParsedSearch = { terms: string[]; tags: string[] };

const TAG = /^#([\p{L}\p{N}_-]*\p{L}[\p{L}\p{N}_-]*)$/u;

export function parseSearch(q: string): ParsedSearch {
  const terms: string[] = [];
  const tags: string[] = [];
  for (const raw of q.trim().split(/\s+/)) {
    if (!raw) continue;
    const tag = TAG.exec(raw);
    if (tag) {
      tags.push((tag[1] as string).toLowerCase());
      continue;
    }
    // Keep letters, digits and inner punctuation; quotes would break the phrase.
    const term = raw.replace(/"/g, '').trim();
    if (/[\p{L}\p{N}]/u.test(term)) terms.push(term);
  }
  return { terms, tags: [...new Set(tags)] };
}

/** FTS5 MATCH expression, or null when there is no text to match. */
export function toFtsQuery(terms: string[]): string | null {
  if (!terms.length) return null;
  return terms
    .map((t, i) => {
      const phrase = `"${t}"`;
      // Prefix only when the word ends in a letter/digit (FTS5 rule for `*`).
      return i === terms.length - 1 && /[\p{L}\p{N}]$/u.test(t) ? `${phrase}*` : phrase;
    })
    .join(' ');
}

/** Snippet markers from the server: \u0002 opens a match, \u0003 closes it. */
export const MARK_OPEN = '\u0002';
export const MARK_CLOSE = '\u0003';
