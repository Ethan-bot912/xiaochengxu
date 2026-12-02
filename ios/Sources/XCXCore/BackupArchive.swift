import Foundation

// MARK: - CRC32 (IEEE 802.3 / zlib polynomial 0xEDB88320), no third-party deps.

enum CRC32 {
    private static let table: [UInt32] = {
        (0...255).map { i -> UInt32 in
            var c = UInt32(i)
            for _ in 0..<8 {
                c = (c & 1 != 0) ? (0xEDB88320 ^ (c >> 1)) : (c >> 1)
            }
            return c
        }
    }()

    static func checksum(_ data: Data) -> UInt32 {
        var crc: UInt32 = 0xFFFFFFFF
        for byte in data {
            let index = Int((crc ^ UInt32(byte)) & 0xFF)
            crc = table[index] ^ (crc >> 8)
        }
        return crc ^ 0xFFFFFFFF
    }
}

/// Minimal standard ZIP reader/writer -- Store (method 0, no compression) only,
/// with IEEE CRC32 per entry. No third-party dependency, per this task's
/// requirement that the app target stay free of external packages. Only the
/// subset of the ZIP spec this app's own writer produces is supported for
/// reading (store-only, no zip64, no encryption, no multi-disk) -- sufficient
/// since export and import are both done by this same type, and a damaged or
/// foreign file is expected to fail validation rather than be best-effort
/// parsed.
enum BackupArchive {
    struct Entry {
        let name: String
        let data: Data
    }

    enum ArchiveError: Error, LocalizedError {
        case truncated
        case badSignature
        case unsupportedCompression
        case crcMismatch(String)
        case notFound(String)

        var errorDescription: String? {
            switch self {
            case .truncated: return "备份文件不完整"
            case .badSignature: return "备份文件格式无法识别"
            case .unsupportedCompression: return "备份文件使用了不支持的压缩方式"
            case .crcMismatch(let name): return "备份文件已损坏（\(name) 校验失败）"
            case .notFound(let name): return "备份文件缺少 \(name)"
            }
        }
    }

    // MARK: Writing

    static func build(_ entries: [Entry]) -> Data {
        var out = Data()
        struct CentralRecord {
            let name: Data
            let crc: UInt32
            let size: UInt32
            let offset: UInt32
        }
        var centralRecords: [CentralRecord] = []

        for entry in entries {
            let nameData = Data(entry.name.utf8)
            let crc = CRC32.checksum(entry.data)
            let size = UInt32(entry.data.count)
            let offset = UInt32(out.count)

            var local = Data()
            local.appendLE(UInt32(0x04034b50))
            local.appendLE(UInt16(20))      // version needed
            local.appendLE(UInt16(0))       // flags
            local.appendLE(UInt16(0))       // method: store
            local.appendLE(UInt16(0))       // mod time
            local.appendLE(UInt16(0x21))    // mod date (arbitrary fixed date)
            local.appendLE(crc)
            local.appendLE(size)            // compressed size
            local.appendLE(size)            // uncompressed size
            local.appendLE(UInt16(nameData.count))
            local.appendLE(UInt16(0))       // extra field length
            local.append(nameData)
            local.append(entry.data)
            out.append(local)

            centralRecords.append(CentralRecord(name: nameData, crc: crc, size: size, offset: offset))
        }

        let centralStart = UInt32(out.count)
        for record in centralRecords {
            var central = Data()
            central.appendLE(UInt32(0x02014b50))
            central.appendLE(UInt16(20))    // version made by
            central.appendLE(UInt16(20))    // version needed
            central.appendLE(UInt16(0))     // flags
            central.appendLE(UInt16(0))     // method: store
            central.appendLE(UInt16(0))     // mod time
            central.appendLE(UInt16(0x21))  // mod date
            central.appendLE(record.crc)
            central.appendLE(record.size)
            central.appendLE(record.size)
            central.appendLE(UInt16(record.name.count))
            central.appendLE(UInt16(0))     // extra length
            central.appendLE(UInt16(0))     // comment length
            central.appendLE(UInt16(0))     // disk number start
            central.appendLE(UInt16(0))     // internal attrs
            central.appendLE(UInt32(0))     // external attrs
            central.appendLE(record.offset)
            central.append(record.name)
            out.append(central)
        }
        let centralSize = UInt32(out.count) - centralStart

        var eocd = Data()
        eocd.appendLE(UInt32(0x06054b50))
        eocd.appendLE(UInt16(0))            // disk number
        eocd.appendLE(UInt16(0))            // disk w/ central dir
        eocd.appendLE(UInt16(centralRecords.count))
        eocd.appendLE(UInt16(centralRecords.count))
        eocd.appendLE(centralSize)
        eocd.appendLE(centralStart)
        eocd.appendLE(UInt16(0))            // comment length
        out.append(eocd)

        return out
    }

    // MARK: Reading

    /// Returns every entry's name and verified-CRC data, or throws if the
    /// archive is truncated, uses an unsupported compression method, or any
    /// entry's stored CRC32 does not match its data (corruption).
    static func read(_ data: Data) throws -> [String: Data] {
        guard data.count >= 22 else { throw ArchiveError.truncated }
        // Locate End Of Central Directory by scanning backward for its
        // signature (no zip comment is ever written by `build`, but scan a
        // reasonable window to tolerate one).
        let maxCommentScan = min(data.count, 65557)
        let searchStart = data.count - maxCommentScan
        var eocdOffset: Int?
        var i = data.count - 22
        while i >= searchStart {
            if data.readLE(UInt32.self, at: i) == 0x06054b50 {
                eocdOffset = i
                break
            }
            i -= 1
        }
        guard let eocdOffset else { throw ArchiveError.badSignature }

        let totalEntries = Int(data.readLE(UInt16.self, at: eocdOffset + 10) ?? 0)
        let centralSize = Int(data.readLE(UInt32.self, at: eocdOffset + 12) ?? 0)
        let centralOffset = Int(data.readLE(UInt32.self, at: eocdOffset + 16) ?? 0)
        guard centralOffset + centralSize <= data.count else { throw ArchiveError.truncated }

        var result: [String: Data] = [:]
        var cursor = centralOffset
        for _ in 0..<totalEntries {
            guard cursor + 46 <= data.count,
                  data.readLE(UInt32.self, at: cursor) == 0x02014b50 else {
                throw ArchiveError.badSignature
            }
            let method = data.readLE(UInt16.self, at: cursor + 10) ?? 0
            let crc = data.readLE(UInt32.self, at: cursor + 16) ?? 0
            let compSize = Int(data.readLE(UInt32.self, at: cursor + 20) ?? 0)
            let nameLen = Int(data.readLE(UInt16.self, at: cursor + 28) ?? 0)
            let extraLen = Int(data.readLE(UInt16.self, at: cursor + 30) ?? 0)
            let commentLen = Int(data.readLE(UInt16.self, at: cursor + 32) ?? 0)
            let localOffset = Int(data.readLE(UInt32.self, at: cursor + 42) ?? 0)
            guard cursor + 46 + nameLen <= data.count else { throw ArchiveError.truncated }
            let nameStart = cursor + 46
            let name = String(decoding: data[data.startIndex + nameStart ..< data.startIndex + nameStart + nameLen], as: UTF8.self)

            guard method == 0 else { throw ArchiveError.unsupportedCompression }

            guard localOffset + 30 <= data.count,
                  data.readLE(UInt32.self, at: localOffset) == 0x04034b50 else {
                throw ArchiveError.badSignature
            }
            let localNameLen = Int(data.readLE(UInt16.self, at: localOffset + 26) ?? 0)
            let localExtraLen = Int(data.readLE(UInt16.self, at: localOffset + 28) ?? 0)
            let dataStart = localOffset + 30 + localNameLen + localExtraLen
            guard dataStart + compSize <= data.count else { throw ArchiveError.truncated }
            let entryData = data.subdata(in: (data.startIndex + dataStart) ..< (data.startIndex + dataStart + compSize))

            guard CRC32.checksum(entryData) == crc else { throw ArchiveError.crcMismatch(name) }

            result[name] = entryData
            cursor = nameStart + nameLen + extraLen + commentLen
        }
        return result
    }
}

private extension Data {
    mutating func appendLE<T: FixedWidthInteger>(_ value: T) {
        var le = value.littleEndian
        Swift.withUnsafeBytes(of: &le) { append(contentsOf: $0) }
    }

    func readLE<T: FixedWidthInteger>(_ type: T.Type, at offset: Int) -> T? {
        let size = MemoryLayout<T>.size
        guard offset >= 0, offset + size <= count else { return nil }
        var value: T = 0
        Swift.withUnsafeMutableBytes(of: &value) { dest in
            _ = self.withUnsafeBytes { src in
                memcpy(dest.baseAddress!, src.baseAddress!.advanced(by: offset), size)
            }
        }
        return T(littleEndian: value)
    }
}
