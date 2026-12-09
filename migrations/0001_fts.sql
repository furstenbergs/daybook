-- Full-text index over entry bodies and tags (SPEC.md §5, DECISIONS.md #1).
-- A normal (not contentless) FTS5 table so snippet()/highlight() work.
-- rowid = entries_fts_map.rowid; kept in sync by the repository layer.
CREATE VIRTUAL TABLE `entries_fts` USING fts5(
	body,
	tags,
	tokenize = 'unicode61 remove_diacritics 2'
);
