import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// The FTS5 virtual table (created in migrations/0001_fts.sql). Declared here,
// outside schema.ts, so Drizzle can build queries against it while
// drizzle-kit never tries to create it as a normal table.
export const entriesFts = sqliteTable('entries_fts', {
  rowid: integer('rowid').notNull(),
  body: text('body').notNull(),
  tags: text('tags').notNull(),
});
