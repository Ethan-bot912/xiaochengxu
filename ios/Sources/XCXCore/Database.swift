import Foundation
import SQLite3

private let SQLITE_TRANSIENT = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

/// Minimal synchronous SQLite wrapper over the C API. Deliberately tiny and
/// dependency-free (no GRDB/SQLite.swift) so the app target has zero external
/// package dependencies, per this task's requirement.
public final class Database {
    private var handle: OpaquePointer?
    public let path: String

    public init(path: String) throws {
        self.path = path
        var db: OpaquePointer?
        if sqlite3_open(path, &db) != SQLITE_OK {
            let msg = db != nil ? String(cString: sqlite3_errmsg(db)) : "unknown sqlite error"
            sqlite3_close(db)
            throw XCXError.database("无法打开数据库: \(msg)")
        }
        self.handle = db
        sqlite3_exec(db, "PRAGMA foreign_keys = ON;", nil, nil, nil)
    }

    deinit {
        sqlite3_close(handle)
    }

    public func exec(_ sql: String) throws {
        var errMsg: UnsafeMutablePointer<Int8>?
        if sqlite3_exec(handle, sql, nil, nil, &errMsg) != SQLITE_OK {
            let msg = errMsg != nil ? String(cString: errMsg!) : "unknown"
            sqlite3_free(errMsg)
            throw XCXError.database("SQL 执行失败: \(msg)\nSQL: \(sql)")
        }
    }

    public func userVersion() -> Int {
        var stmt: OpaquePointer?
        defer { sqlite3_finalize(stmt) }
        sqlite3_prepare_v2(handle, "PRAGMA user_version;", -1, &stmt, nil)
        if sqlite3_step(stmt) == SQLITE_ROW {
            return Int(sqlite3_column_int(stmt, 0))
        }
        return 0
    }

    public func setUserVersion(_ v: Int) throws {
        try exec("PRAGMA user_version = \(v);")
    }

    /// Runs `body` inside BEGIN IMMEDIATE / COMMIT, rolling back on any thrown error
    /// so partial writes never persist (used by addShop's wish-to-shop conversion).
    public func transaction<T>(_ body: () throws -> T) throws -> T {
        try exec("BEGIN IMMEDIATE;")
        do {
            let result = try body()
            try exec("COMMIT;")
            return result
        } catch {
            try? exec("ROLLBACK;")
            throw error
        }
    }

    public final class Statement {
        let stmt: OpaquePointer
        init(_ stmt: OpaquePointer) { self.stmt = stmt }
        deinit { sqlite3_finalize(stmt) }

        public func bind(_ index: Int32, _ value: Int) { sqlite3_bind_int64(stmt, index, Int64(value)) }
        public func bind(_ index: Int32, _ value: Int64) { sqlite3_bind_int64(stmt, index, value) }
        public func bind(_ index: Int32, _ value: String) { sqlite3_bind_text(stmt, index, value, -1, SQLITE_TRANSIENT) }
        public func bindNull(_ index: Int32) { sqlite3_bind_null(stmt, index) }
        public func bindOptional(_ index: Int32, _ value: String?) {
            if let v = value { bind(index, v) } else { bindNull(index) }
        }

        @discardableResult
        public func step() -> Int32 { sqlite3_step(stmt) }

        public func columnText(_ index: Int32) -> String {
            guard let c = sqlite3_column_text(stmt, index) else { return "" }
            return String(cString: c)
        }
        public func columnTextOptional(_ index: Int32) -> String? {
            guard sqlite3_column_type(stmt, index) != SQLITE_NULL, let c = sqlite3_column_text(stmt, index) else { return nil }
            return String(cString: c)
        }
        public func columnInt(_ index: Int32) -> Int { Int(sqlite3_column_int64(stmt, index)) }
        public func columnInt64(_ index: Int32) -> Int64 { sqlite3_column_int64(stmt, index) }
    }

    public func prepare(_ sql: String) throws -> Statement {
        var stmt: OpaquePointer?
        if sqlite3_prepare_v2(handle, sql, -1, &stmt, nil) != SQLITE_OK {
            let msg = String(cString: sqlite3_errmsg(handle))
            throw XCXError.database("准备语句失败: \(msg)\nSQL: \(sql)")
        }
        return Statement(stmt!)
    }

    public func lastInsertRowId() -> Int64 {
        sqlite3_last_insert_rowid(handle)
    }
}
