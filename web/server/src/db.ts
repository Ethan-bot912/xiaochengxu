// Local SQLite database — replaces the platform-injected artifact DB.
//
// Opens `<project>/app.db` with `bun:sqlite` + drizzle. When the file does
// not exist yet (fresh checkout), the drizzle migration SQL files in
// `drizzle/` are applied in journal order, which creates every table the
// app needs; the seed data itself is then inserted on first use by the
// `importSeed` action, exactly like the space version did on first open.

import { Database } from "bun:sqlite";
import { drizzle, type BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as schema from "./schema";

export function openDb(
  dbPath: string,
  drizzleDir: string,
): { sqlite: Database; db: BunSQLiteDatabase<typeof schema> } {
  const existed = existsSync(dbPath);
  const sqlite = new Database(dbPath);
  const db = drizzle(sqlite, { schema });
  if (!existed) {
    const journal = JSON.parse(
      readFileSync(join(drizzleDir, "meta", "_journal.json"), "utf8"),
    ) as { entries: { tag: string }[] };
    for (const entry of journal.entries) {
      const sql = readFileSync(join(drizzleDir, `${entry.tag}.sql`), "utf8");
      for (const statement of sql.split("--> statement-breakpoint")) {
        const trimmed = statement.trim();
        if (trimmed) sqlite.exec(trimmed);
      }
    }
  }
  sqlite.transaction(() => {
    const { user_version } = sqlite.query<{ user_version: number }, []>("PRAGMA user_version").get()!;
    if (user_version < 4) sqlite.exec(`
      ALTER TABLE shops ADD COLUMN address TEXT NOT NULL DEFAULT '';
      ALTER TABLE wishlist ADD COLUMN address TEXT NOT NULL DEFAULT '';
      ALTER TABLE dances ADD COLUMN address TEXT NOT NULL DEFAULT '';
    `);
    if (user_version < 5) {
      sqlite.exec("ALTER TABLE dances ADD COLUMN city TEXT NOT NULL DEFAULT ''; PRAGMA user_version = 5;");
    }
    if (user_version < 6) {
      sqlite.exec(`
        ALTER TABLE shops ADD COLUMN dishes TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE shops ADD COLUMN photo_keys TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE dances ADD COLUMN photo_keys TEXT NOT NULL DEFAULT '[]';
        PRAGMA user_version = 6;
      `);
    }
    // Keep the previous browser draw available for replay. The old ledger
    // cannot distinguish a missing collection from an intentional deletion.
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS today_draws (
        date TEXT PRIMARY KEY NOT NULL, face_index INTEGER NOT NULL, name TEXT NOT NULL,
        mood_word TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
      );
      WITH legacy(value) AS (
        SELECT CASE WHEN json_valid(value) THEN value ELSE NULL END FROM meta WHERE key = 'todayDraw'
      )
      INSERT OR IGNORE INTO today_draws (date, face_index, name, mood_word, created_at)
      SELECT json_extract(value, '$.date'), json_extract(value, '$.faceIndex'),
             json_extract(value, '$.name'), json_extract(value, '$.moodWord'), unixepoch() * 1000
      FROM legacy
      WHERE json_type(value, '$.date') = 'text'
        AND json_type(value, '$.faceIndex') = 'integer'
        AND json_type(value, '$.name') = 'text'
        AND json_type(value, '$.moodWord') = 'text';
    `);
  }).immediate();
  return { sqlite, db };
}
