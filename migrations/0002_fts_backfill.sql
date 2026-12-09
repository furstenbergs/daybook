-- Index entries written before the search index was kept in sync (M2/M3).
INSERT OR IGNORE INTO entries_fts_map (entry_id) SELECT id FROM entries;
--> statement-breakpoint
DELETE FROM entries_fts;
--> statement-breakpoint
INSERT INTO entries_fts (rowid, body, tags)
SELECT m.rowid, e.body, coalesce((
  SELECT group_concat(t.name, ' ') FROM entry_tags et JOIN tags t ON t.id = et.tag_id
  WHERE et.entry_id = e.id
), '')
FROM entries_fts_map m JOIN entries e ON e.id = m.entry_id
WHERE e.deleted_at IS NULL;
