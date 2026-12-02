import Foundation

public protocol BlobStore {
    func put(_ data: Data, contentType: String) throws -> String
    func read(_ key: String) throws -> (data: Data, contentType: String)?
    func delete(_ key: String) throws
    func exists(_ key: String) -> Bool
    /// Writes `data` under the EXACT `key` given (no new key generated).
    /// Used only by backup restore, where the key must match the one
    /// recorded in the restored row (`shops.photo_key`) so references stay
    /// valid after the swap.
    func putRaw(_ data: Data, key: String) throws
}

/// Local file-backed blob store -- the iOS equivalent of the standalone server's
/// `server/src/blobs.ts` (which wrote into a `blobs/` folder next to app.db).
/// Here it writes under `Application Support/xcx/blobs/` (the App target wires
/// up that directory; tests pass a temp directory).
public final class FileBlobStore: BlobStore {
    private let dir: URL

    public init(directory: URL) throws {
        self.dir = directory
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    private static let extByType: [String: String] = [
        "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic",
    ]
    private static let typeByExt: [String: String] = {
        var m: [String: String] = [:]
        for (k, v) in extByType where m[v] == nil { m[v] = k }
        return m
    }()

    public func put(_ data: Data, contentType: String) throws -> String {
        let ext = Self.extByType[contentType.lowercased()] ?? "bin"
        let key = "shop-photo-\(Int(Date().timeIntervalSince1970 * 1000))-\(UUID().uuidString.prefix(8).lowercased()).\(ext)"
        let url = dir.appendingPathComponent(key)
        try data.write(to: url, options: .atomic)
        return key
    }

    public func read(_ key: String) throws -> (data: Data, contentType: String)? {
        guard !key.isEmpty, !key.contains("/") else { return nil }
        let url = dir.appendingPathComponent(key)
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        let data = try Data(contentsOf: url)
        let ext = url.pathExtension.lowercased()
        return (data, Self.typeByExt[ext] ?? "application/octet-stream")
    }

    public func delete(_ key: String) throws {
        let url = dir.appendingPathComponent(key)
        if FileManager.default.fileExists(atPath: url.path) {
            try FileManager.default.removeItem(at: url)
        }
    }

    public func exists(_ key: String) -> Bool {
        FileManager.default.fileExists(atPath: dir.appendingPathComponent(key).path)
    }

    public func putRaw(_ data: Data, key: String) throws {
        guard !key.isEmpty, key != ".", !key.contains("/"), !key.contains("..") else {
            throw XCXError.invalidArgs("非法的 blob key: \(key)")
        }
        let url = dir.appendingPathComponent(key)
        try data.write(to: url, options: .atomic)
    }
}
