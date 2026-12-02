import Foundation

/// Process-wide singleton owning the SQLite connection, blob store and
/// ActionDispatcher. Replaces the standalone project's long-lived Node server
/// process -- here the "server" is just this object, constructed once per app
/// launch. Storage lives under `Application Support/xcx/` (sandbox-private,
/// survives app updates, excluded from iCloud backup is NOT configured here --
/// revisit if the product requires it).
@MainActor
final class XCXAppEnvironment {
    static let shared = XCXAppEnvironment()

    let dispatcher: ActionDispatcher
    let blobs: FileBlobStore
    /// Same `Store` instance `dispatcher` wraps internally -- exposed
    /// separately so native-only features (XCXSafety's backup export/
    /// import/status) can call Store methods that are not part of the
    /// `{action, args}` JSON surface, without going through the dispatcher.
    let store: Store

    private init() {
        let fm = FileManager.default
        let support = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("xcx", isDirectory: true)
        do {
            try fm.createDirectory(at: support, withIntermediateDirectories: true)
            let db = try Database(path: support.appendingPathComponent("app.db").path)
            try Migrations.migrate(db)
            let blobStore = try FileBlobStore(directory: support.appendingPathComponent("blobs", isDirectory: true))
            self.blobs = blobStore
            let store = Store(db: db, blobs: blobStore)
            self.store = store
            self.dispatcher = ActionDispatcher(store: store)
        } catch {
            fatalError("无法初始化本地数据库/存储: \(error)")
        }
    }
}

/// All "today" values passed into ActionDispatcher come from here -- the
/// device's local natural day -- never from inside XCXCore (see DateUtil's
/// own doc comment on why: there is no server clock in this port).
enum XCXDateProvider {
    static func todayIso() -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .autoupdatingCurrent
        return DateUtil.isoString(from: Date(), calendar: calendar)
    }
}
