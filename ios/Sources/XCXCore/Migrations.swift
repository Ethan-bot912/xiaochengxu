import Foundation

/// PRAGMA user_version-based migration chain. v1/v2 are faithful ports of the
/// standalone project's `drizzle/0002_xiaochengxu_tables.sql` and
/// `drizzle/0003_wishlist_province.sql` (verified against both files and against
/// `app.db`'s actual `.schema` output during the architecture review). v3 is new
/// in this iOS port: see Store.drawTodayCard. v4 adds optional place addresses and v5 adds dance cities.
enum Migrations {
    /// Port of drizzle/0002_xiaochengxu_tables.sql. That file's first statement
    /// (`DROP TABLE entries`) is omitted here: `entries` was leftover from
    /// 0001_initial.sql and never exists in a fresh iOS database.
    static let v1 = """
    CREATE TABLE meta ( key TEXT PRIMARY KEY, value TEXT NOT NULL );
    CREATE TABLE shops (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, prov TEXT NOT NULL, city TEXT NOT NULL,
      cat TEXT NOT NULL DEFAULT 'other', stars INTEGER NOT NULL DEFAULT 0, date TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '', photo_key TEXT, is_seed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
    );
    CREATE TABLE wishlist (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, city TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '', is_seed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
    );
    CREATE TABLE cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT, face_index INTEGER NOT NULL, name TEXT NOT NULL, iso TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '[]', mood_word TEXT NOT NULL DEFAULT '', is_seed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
    );
    CREATE TABLE dances (
      id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, minutes INTEGER NOT NULL DEFAULT 60,
      studio TEXT NOT NULL DEFAULT '', style TEXT NOT NULL DEFAULT '', time_text TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '', is_seed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
    );
    CREATE TABLE moods (
      id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, word TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
    );
    CREATE TABLE custom_provs ( key TEXT PRIMARY KEY, short TEXT NOT NULL, full TEXT NOT NULL );
    """

    /// Port of drizzle/0003_wishlist_province.sql.
    static let v2 = "ALTER TABLE wishlist ADD COLUMN prov TEXT NOT NULL DEFAULT '';"

    /// New in the iOS port: persists which card was drawn on a given local natural
    /// day, so the one-draw-per-day rule (this task / spec section 4) survives relaunch.
    static let v3 = """
    CREATE TABLE today_draws (
      date TEXT PRIMARY KEY, face_index INTEGER NOT NULL, name TEXT NOT NULL, mood_word TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
    );
    """

    static let v4 = """
    ALTER TABLE shops ADD COLUMN address TEXT NOT NULL DEFAULT '';
    ALTER TABLE wishlist ADD COLUMN address TEXT NOT NULL DEFAULT '';
    ALTER TABLE dances ADD COLUMN address TEXT NOT NULL DEFAULT '';
    """

    static let v5 = "ALTER TABLE dances ADD COLUMN city TEXT NOT NULL DEFAULT '';"

    /// New in this task (phase 2 data layer): multi-dish tagging on shops plus
    /// multi-photo support on shops and dances. `photo_keys` stores a JSON
    /// array of additional photo keys alongside shops' existing singular
    /// `photo_key` (kept for back-compat with v1-v5 data and backups);
    /// dances had no photo column before this, so `photo_keys` is their only one.
    static let v6 = """
        ALTER TABLE shops ADD COLUMN dishes TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE shops ADD COLUMN photo_keys TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE dances ADD COLUMN photo_keys TEXT NOT NULL DEFAULT '[]';
        """

    static func migrate(_ db: Database) throws {
        guard db.userVersion() < 6 else { return }
        try db.transaction {
            let version = db.userVersion()
            guard version < 6 else { return }
            if version < 1 { try db.exec(v1) }
            if version < 2 { try db.exec(v2) }
            if version < 3 { try db.exec(v3) }
            if version < 4 { try db.exec(v4) }
            if version < 5 { try db.exec(v5) }
            try db.exec(v6)
            try db.setUserVersion(6)
        }
    }
}
