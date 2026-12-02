import Foundation
import SQLite3

/// Core business logic ported from the standalone project's `server/src/actions.ts`,
/// with the fixes required by this task layered in (see inline notes at each method).
/// Writes that must commit together run inside `db.transaction`.
public final class Store {
    private let db: Database
    private let blobs: BlobStore

    public init(db: Database, blobs: BlobStore) {
        self.db = db
        self.blobs = blobs
    }

    // MARK: - Photo / dish helpers (phase 2 data layer)

    private static let maxPhotosPerRecord = 6
    private static let maxDishes = 12
    private static let maxDishLength = 30

    private func encodeJSONArray(_ arr: [String]) -> String {
        guard let data = try? JSONEncoder().encode(arr) else { return "[]" }
        return String(decoding: data, as: UTF8.self)
    }

    private func decodeJSONArray(_ raw: String) -> [String] {
        (try? JSONDecoder().decode([String].self, from: Data(raw.utf8))) ?? []
    }

    /// Trims, drops empties/over-length entries, dedupes, and caps at 12.
    /// Returns nil (meaning "leave existing value untouched") only when the
    /// caller passed nil; an explicit empty array clears the dish list.
    private func sanitizeDishes(_ dishes: [String]?) -> [String]? {
        guard let dishes else { return nil }
        var seen = Set<String>()
        var out: [String] = []
        for raw in dishes {
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty, trimmed.count <= Self.maxDishLength else { continue }
            guard seen.insert(trimmed).inserted else { continue }
            out.append(trimmed)
            if out.count >= Self.maxDishes { break }
        }
        return out
    }

    /// Combines the legacy singular `photoKey` with the `photoKeys` JSON array,
    /// deduplicated and mapped to `./blobs/<key>` -- the single source of
    /// truth for every list*/export path that needs a record's photo URLs.
    private func photoUrls(photoKey: String?, photoKeysRaw: String) -> [String] {
        var seen = Set<String>()
        var keys: [String] = []
        if let photoKey, !photoKey.isEmpty, seen.insert(photoKey).inserted { keys.append(photoKey) }
        for key in decodeJSONArray(photoKeysRaw) where seen.insert(key).inserted { keys.append(key) }
        return keys.map { "./blobs/\($0)" }
    }

    /// Writes every `PhotoUpload` in order, stopping once `existing.count +
    /// newly-written` reaches the 6-photo cap. Used by both addShop/addDance
    /// (existing = []) and the updateShop/updateDance kept+new merge path.
    private func putPhotos(_ photos: [PhotoUpload], existingCount: Int) throws -> [String] {
        var out: [String] = []
        do {
            for p in photos {
                guard existingCount + out.count < Self.maxPhotosPerRecord else { break }
                guard let data = Data(base64Encoded: p.base64) else {
                    throw XCXError.invalidArgs("照片数据不是合法的 base64")
                }
                out.append(try blobs.put(data, contentType: p.type ?? "image/jpeg"))
            }
            return out
        } catch {
            for key in out { try? blobs.delete(key) }
            throw error
        }
    }

    // MARK: - State

    public func getState(today: String) throws -> StateResponse {
        StateResponse(
            seeded: try metaGet("seeded") == "1",
            shops: try listShops(),
            wishlist: try listWishlist(),
            cards: try listCards(),
            dances: try listDances(),
            moods: try listMoods(),
            customProvs: try listCustomProvs(),
            todayDraw: try todayDrawRow(for: today)
        )
    }

    private func listShops() throws -> [ShopOut] {
        let stmt = try db.prepare("SELECT id, name, prov, city, address, cat, stars, date, note, photo_key, is_seed, dishes, photo_keys FROM shops ORDER BY date DESC, id DESC;")
        var out: [ShopOut] = []
        while stmt.step() == SQLITE_ROW {
            let photoKey = stmt.columnTextOptional(9)
            let urls = photoUrls(photoKey: photoKey, photoKeysRaw: stmt.columnText(12))
            out.append(ShopOut(
                id: stmt.columnInt(0), name: stmt.columnText(1), prov: stmt.columnText(2), city: stmt.columnText(3),
                address: stmt.columnText(4), cat: stmt.columnText(5), stars: stmt.columnInt(6),
                date: stmt.columnText(7), note: stmt.columnText(8),
                photoUrl: urls.first, isSeed: stmt.columnInt(10) != 0,
                dishes: decodeJSONArray(stmt.columnText(11)), photoUrls: urls
            ))
        }
        return out
    }

    private func listWishlist() throws -> [WishOut] {
        let stmt = try db.prepare("SELECT id, name, city, prov, note, is_seed, address FROM wishlist ORDER BY id DESC;")
        var out: [WishOut] = []
        while stmt.step() == SQLITE_ROW {
            out.append(WishOut(
                id: stmt.columnInt(0), name: stmt.columnText(1), city: stmt.columnText(2),
                prov: stmt.columnText(3), note: stmt.columnText(4), isSeed: stmt.columnInt(5) != 0,
                address: stmt.columnText(6)
            ))
        }
        return out
    }

    private func listCards() throws -> [CardOut] {
        let stmt = try db.prepare("SELECT id, face_index, name, iso, tags, mood_word, is_seed FROM cards ORDER BY iso DESC, id DESC;")
        var out: [CardOut] = []
        while stmt.step() == SQLITE_ROW {
            let tagsStr = stmt.columnText(4)
            let tags = (try? JSONDecoder().decode([String].self, from: Data(tagsStr.utf8))) ?? []
            out.append(CardOut(
                id: stmt.columnInt(0), faceIndex: stmt.columnInt(1), name: stmt.columnText(2), iso: stmt.columnText(3),
                tags: tags, moodWord: stmt.columnText(5), isSeed: stmt.columnInt(6) != 0
            ))
        }
        return out
    }

    private func listDances() throws -> [DanceOut] {
        let stmt = try db.prepare("SELECT id, date, minutes, studio, style, time_text, note, is_seed, address, city, photo_keys FROM dances ORDER BY date DESC, id DESC;")
        var out: [DanceOut] = []
        while stmt.step() == SQLITE_ROW {
            let urls = photoUrls(photoKey: nil, photoKeysRaw: stmt.columnText(10))
            out.append(DanceOut(
                id: stmt.columnInt(0), date: stmt.columnText(1), minutes: stmt.columnInt(2), studio: stmt.columnText(3),
                style: stmt.columnText(4), timeText: stmt.columnText(5), note: stmt.columnText(6),
                isSeed: stmt.columnInt(7) != 0, address: stmt.columnText(8), city: stmt.columnText(9),
                photoUrls: urls
            ))
        }
        return out
    }

    private func listMoods() throws -> [MoodOut] {
        let stmt = try db.prepare("SELECT id, date, word, note, created_at FROM moods ORDER BY date DESC, id DESC;")
        var out: [MoodOut] = []
        while stmt.step() == SQLITE_ROW {
            out.append(MoodOut(
                id: stmt.columnInt(0), date: stmt.columnText(1), word: stmt.columnText(2),
                note: stmt.columnText(3), createdAt: stmt.columnInt64(4)
            ))
        }
        return out
    }

    private func listCustomProvs() throws -> [ProvOut] {
        let stmt = try db.prepare("SELECT key, short, full FROM custom_provs ORDER BY key;")
        var out: [ProvOut] = []
        while stmt.step() == SQLITE_ROW {
            out.append(ProvOut(key: stmt.columnText(0), short: stmt.columnText(1), full: stmt.columnText(2)))
        }
        return out
    }

    private func todayDrawRow(for date: String) throws -> TodayDrawOut? {
        let stmt = try db.prepare("SELECT date, face_index, name, mood_word FROM today_draws WHERE date = ? LIMIT 1;")
        stmt.bind(1, date)
        guard stmt.step() == SQLITE_ROW else { return nil }
        return TodayDrawOut(date: stmt.columnText(0), faceIndex: stmt.columnInt(1), name: stmt.columnText(2), moodWord: stmt.columnText(3))
    }

    // MARK: - importSeed
    // REQUIRED FIX (spec §2/§10, this task item 3a): first launch must be strictly
    // empty. This action is kept for API/back-compat with the typed client's Actions
    // surface, but it never writes demo rows -- it only records that seeding was
    // "handled" so the client doesn't keep re-prompting.
    @discardableResult
    public func importSeed() throws -> ImportSeedResponse {
        let already = try metaGet("seeded") == "1"
        if !already { try metaSet("seeded", "1") }
        return ImportSeedResponse(ok: true, already: already)
    }

    private func metaGet(_ key: String) throws -> String? {
        let stmt = try db.prepare("SELECT value FROM meta WHERE key = ?;")
        stmt.bind(1, key)
        guard stmt.step() == SQLITE_ROW else { return nil }
        return stmt.columnText(0)
    }

    private func metaSet(_ key: String, _ value: String) throws {
        let stmt = try db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;")
        stmt.bind(1, key); stmt.bind(2, value)
        _ = stmt.step()
    }

    // MARK: - Shops

    public func addShop(_ req: AddShopRequest, today: String) throws -> AddShopResponse {
        try DateUtil.validateIso(req.date, today: today)
        // Compatibility merge: a legacy photoBase64 (if present) is treated as
        // the FIRST photo, followed by the new `photos` array, capped at 6
        // total. The first written key becomes the legacy singular `photo_key`;
        // the rest are persisted as the `photo_keys` JSON array.
        var combinedPhotos: [PhotoUpload] = []
        if let b64 = req.photoBase64 { combinedPhotos.append(PhotoUpload(base64: b64, type: req.photoType)) }
        combinedPhotos.append(contentsOf: req.photos ?? [])
        let writtenKeys = try putPhotos(combinedPhotos, existingCount: 0)
        let photoKey = writtenKeys.first
        let extraPhotoKeys = encodeJSONArray(Array(writtenKeys.dropFirst()))
        let dishesJSON = encodeJSONArray(sanitizeDishes(req.dishes) ?? [])
        return try db.transaction {
            let counts = try db.prepare("""
                SELECT COUNT(*), COUNT(CASE WHEN prov = ? THEN 1 END), COUNT(CASE WHEN city = ? THEN 1 END) FROM shops;
                """)
            counts.bind(1, req.prov); counts.bind(2, req.city)
            guard counts.step() == SQLITE_ROW else { throw XCXError.database("读取店铺数量失败") }
            let totalAfter = counts.columnInt(0) + 1
            let milestone: String?
            if counts.columnInt(1) == 0 {
                milestone = "新点亮一个省啦"
            } else if counts.columnInt(2) == 0 {
                milestone = "新城市 · \(req.city)"
            } else if totalAfter % 10 == 0 {
                milestone = "第 \(totalAfter) 家店啦"
            } else {
                milestone = nil
            }

            let ins = try db.prepare("""
                INSERT INTO shops (name, prov, city, cat, stars, date, note, photo_key, address, dishes, photo_keys, is_seed, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?);
                """)
            ins.bind(1, req.name); ins.bind(2, req.prov); ins.bind(3, req.city); ins.bind(4, req.cat)
            ins.bind(5, req.stars); ins.bind(6, req.date); ins.bind(7, req.note ?? "")
            ins.bindOptional(8, photoKey); ins.bind(9, req.address ?? ""); ins.bind(10, dishesJSON)
            ins.bind(11, extraPhotoKeys); ins.bind(12, DateUtil.nowMillis())
            guard ins.step() == SQLITE_DONE else { throw XCXError.database("插入店铺失败") }
            let id = db.lastInsertRowId()
            if let wishId = req.wishId {
                let del = try db.prepare("DELETE FROM wishlist WHERE id = ?;")
                del.bind(1, Int64(wishId))
                guard del.step() == SQLITE_DONE else { throw XCXError.database("删除想吃清单失败") }
            }
            return AddShopResponse(id: Int(id), milestone: milestone)
        }
    }

    public func updateShop(_ req: UpdateShopRequest, today: String) throws -> OkResponse {
        try DateUtil.validateIso(req.date, today: today)
        let existing = try db.prepare("SELECT photo_key, photo_keys, dishes FROM shops WHERE id = ?;")
        existing.bind(1, Int64(req.id))
        guard existing.step() == SQLITE_ROW else { throw XCXError.notFound("店铺不存在: \(req.id)") }
        let oldPhotoKey = existing.columnTextOptional(0)
        let oldPhotoKeysRaw = existing.columnText(1)
        let oldDishesRaw = existing.columnText(2)

        var newPhotoKey: String?
        var newPhotoKeysJSON: String
        var addedKeys: [String] = []
        var staleKeys: [String] = []

        if req.keptPhotoUrls != nil || req.newPhotos != nil {
            // Multi-photo path: `keptPhotoUrls` must reference THIS shop's own
            // existing keys (legacy photo_key + photo_keys) -- any URL not
            // matching an old key is silently dropped rather than trusted, so
            // a stale/foreign URL can't resurrect or adopt someone else's blob.
            var oldKeys = Set(decodeJSONArray(oldPhotoKeysRaw))
            if let oldPhotoKey { oldKeys.insert(oldPhotoKey) }
            let keptKeys: [String] = (req.keptPhotoUrls ?? []).compactMap { url in
                guard url.hasPrefix("./blobs/") else { return nil }
                let key = String(url.dropFirst("./blobs/".count))
                return oldKeys.contains(key) ? key : nil
            }
            let keptSet = Set(keptKeys)
            staleKeys = Array(oldKeys.subtracting(keptSet))
            addedKeys = try putPhotos(req.newPhotos ?? [], existingCount: keptKeys.count)
            let allKeys = Array((keptKeys + addedKeys).prefix(Self.maxPhotosPerRecord))
            newPhotoKey = allKeys.first
            newPhotoKeysJSON = encodeJSONArray(Array(allKeys.dropFirst()))
        } else {
            // Legacy compatibility branch: photoBase64 / removePhoto only ever
            // touch the singular `photo_key`; the `photo_keys` array (if any
            // was ever populated via the new path) is left untouched.
            var legacyKey = oldPhotoKey
            if let b64 = req.photoBase64 {
                guard let data = Data(base64Encoded: b64) else { throw XCXError.invalidArgs("photoBase64 不是合法的 base64") }
                let written = try blobs.put(data, contentType: req.photoType ?? "image/jpeg")
                addedKeys = [written]
                if let old = oldPhotoKey { staleKeys = [old] }
                legacyKey = written
            } else if req.removePhoto == true {
                if let old = oldPhotoKey { staleKeys = [old] }
                legacyKey = nil
            }
            newPhotoKey = legacyKey
            newPhotoKeysJSON = oldPhotoKeysRaw
        }

        let dishesJSON = sanitizeDishes(req.dishes).map(encodeJSONArray) ?? oldDishesRaw

        do {
            let upd = try db.prepare("""
                UPDATE shops SET name = ?, prov = ?, city = ?, cat = ?, stars = ?, date = ?, note = ?, photo_key = ?,
                    address = COALESCE(?, address), dishes = ?, photo_keys = ?
                WHERE id = ?;
                """)
            upd.bind(1, req.name); upd.bind(2, req.prov); upd.bind(3, req.city); upd.bind(4, req.cat)
            upd.bind(5, req.stars); upd.bind(6, req.date); upd.bind(7, req.note ?? "")
            upd.bindOptional(8, newPhotoKey); upd.bindOptional(9, req.address); upd.bind(10, dishesJSON); upd.bind(11, newPhotoKeysJSON)
            upd.bind(12, Int64(req.id))
            guard upd.step() == SQLITE_DONE else { throw XCXError.database("更新店铺失败") }
        } catch {
            for key in addedKeys { try? blobs.delete(key) }
            throw error
        }
        for staleKey in staleKeys { try? blobs.delete(staleKey) }
        return OkResponse(ok: true)
    }

    public func deleteShop(_ req: DeleteShopRequest) throws -> OkResponse {
        let sel = try db.prepare("SELECT photo_key, photo_keys FROM shops WHERE id = ?;")
        sel.bind(1, Int64(req.id))
        if sel.step() == SQLITE_ROW {
            if let key = sel.columnTextOptional(0) { try blobs.delete(key) }
            for key in decodeJSONArray(sel.columnText(1)) { try blobs.delete(key) }
        }
        let del = try db.prepare("DELETE FROM shops WHERE id = ?;")
        del.bind(1, Int64(req.id))
        guard del.step() == SQLITE_DONE else { throw XCXError.database("删除店铺失败") }
        return OkResponse(ok: true)
    }

    // MARK: - Wishlist

    public func addWish(_ req: AddWishRequest) throws -> AddWishResponse {
        let ins = try db.prepare("INSERT INTO wishlist (name, city, prov, note, address, is_seed, created_at) VALUES (?, ?, ?, ?, ?, 0, ?);")
        ins.bind(1, req.name); ins.bind(2, req.city ?? ""); ins.bind(3, req.prov ?? ""); ins.bind(4, req.note ?? "")
        ins.bind(5, req.address ?? ""); ins.bind(6, DateUtil.nowMillis())
        guard ins.step() == SQLITE_DONE else { throw XCXError.database("插入想吃清单失败") }
        return AddWishResponse(id: Int(db.lastInsertRowId()))
    }

    public func deleteWish(_ req: DeleteWishRequest) throws -> OkResponse {
        let del = try db.prepare("DELETE FROM wishlist WHERE id = ?;")
        del.bind(1, Int64(req.id))
        guard del.step() == SQLITE_DONE else { throw XCXError.database("删除想吃清单失败") }
        return OkResponse(ok: true)
    }

    public func updateWish(_ req: UpdateWishRequest) throws -> OkResponse {
        let existing = try db.prepare("SELECT id FROM wishlist WHERE id = ?;")
        existing.bind(1, Int64(req.id))
        guard existing.step() == SQLITE_ROW else { throw XCXError.notFound("想吃清单记录不存在: \(req.id)") }
        let upd = try db.prepare("""
            UPDATE wishlist SET name = ?, city = COALESCE(?, city), prov = COALESCE(?, prov),
                address = COALESCE(?, address), note = COALESCE(?, note)
            WHERE id = ?;
            """)
        upd.bind(1, req.name); upd.bindOptional(2, req.city); upd.bindOptional(3, req.prov)
        upd.bindOptional(4, req.address); upd.bindOptional(5, req.note); upd.bind(6, Int64(req.id))
        guard upd.step() == SQLITE_DONE else { throw XCXError.database("更新想吃清单失败") }
        return OkResponse(ok: true)
    }

    // MARK: - Cards

    private func cardID(iso: String, faceIndex: Int, moodWord: String) throws -> Int? {
        let stmt = try db.prepare("SELECT id FROM cards WHERE iso = ? AND face_index = ? AND mood_word = ? ORDER BY id LIMIT 1;")
        stmt.bind(1, iso); stmt.bind(2, faceIndex); stmt.bind(3, moodWord)
        switch stmt.step() {
        case SQLITE_ROW: return stmt.columnInt(0)
        case SQLITE_DONE: return nil
        default: throw XCXError.database("读取收藏卡片失败")
        }
    }

    private func insertCard(iso: String, faceIndex: Int, name: String, tags: String, moodWord: String) throws -> Int {
        let ins = try db.prepare("INSERT INTO cards (face_index, name, iso, tags, mood_word, is_seed, created_at) VALUES (?, ?, ?, ?, ?, 0, ?);")
        ins.bind(1, faceIndex); ins.bind(2, name); ins.bind(3, iso); ins.bind(4, tags)
        ins.bind(5, moodWord); ins.bind(6, DateUtil.nowMillis())
        guard ins.step() == SQLITE_DONE else { throw XCXError.database("收藏卡片失败") }
        return Int(db.lastInsertRowId())
    }

    public func collectCard(_ req: CollectCardRequest) throws -> CollectCardResponse {
        try DateUtil.validateIso(req.iso)
        guard (0..<30).contains(req.faceIndex) else { throw XCXError.invalidArgs("今日卡索引超出范围") }
        let tagsData = try JSONEncoder().encode(req.tags)
        let tags = String(decoding: tagsData, as: UTF8.self)
        let moodWord = req.moodWord ?? ""
        return try db.transaction {
            if let id = try cardID(iso: req.iso, faceIndex: req.faceIndex, moodWord: moodWord) {
                let update = try db.prepare("UPDATE cards SET tags = ? WHERE id = ?;")
                update.bind(1, tags); update.bind(2, id)
                guard update.step() == SQLITE_DONE else { throw XCXError.database("更新卡片标签失败") }
                return CollectCardResponse(id: id)
            }
            let id = try insertCard(iso: req.iso, faceIndex: req.faceIndex, name: req.name, tags: tags, moodWord: moodWord)
            return CollectCardResponse(id: id)
        }
    }

    public func deleteCard(_ req: DeleteCardRequest) throws -> OkResponse {
        let del = try db.prepare("DELETE FROM cards WHERE id = ?;")
        del.bind(1, Int64(req.id))
        guard del.step() == SQLITE_DONE else { throw XCXError.database("删除卡片失败") }
        return OkResponse(ok: true)
    }

    // MARK: - Dances

    public func addDance(_ req: AddDanceRequest, today: String) throws -> AddDanceResponse {
        try DateUtil.validateIso(req.date, today: today)
        let photoKeys = try putPhotos(req.photos ?? [], existingCount: 0)
        let photoKeysJSON = encodeJSONArray(photoKeys)
        let ins = try db.prepare("""
            INSERT INTO dances (date, minutes, studio, style, time_text, note, address, city, photo_keys, is_seed, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?);
            """)
        ins.bind(1, req.date); ins.bind(2, req.minutes); ins.bind(3, req.studio ?? ""); ins.bind(4, req.style ?? "")
        ins.bind(5, req.timeText ?? ""); ins.bind(6, req.note ?? "")
        ins.bind(7, req.address ?? ""); ins.bind(8, PlaceLookup.normalizeCity(req.city ?? "")); ins.bind(9, photoKeysJSON)
        ins.bind(10, DateUtil.nowMillis())
        guard ins.step() == SQLITE_DONE else { throw XCXError.database("插入跳舞记录失败") }
        return AddDanceResponse(id: Int(db.lastInsertRowId()))
    }

    public func deleteDance(_ req: DeleteDanceRequest) throws -> OkResponse {
        let sel = try db.prepare("SELECT photo_keys FROM dances WHERE id = ?;")
        sel.bind(1, Int64(req.id))
        if sel.step() == SQLITE_ROW {
            for key in decodeJSONArray(sel.columnText(0)) { try blobs.delete(key) }
        }
        let del = try db.prepare("DELETE FROM dances WHERE id = ?;")
        del.bind(1, Int64(req.id))
        guard del.step() == SQLITE_DONE else { throw XCXError.database("删除跳舞记录失败") }
        return OkResponse(ok: true)
    }

    public func updateDance(_ req: UpdateDanceRequest, today: String) throws -> OkResponse {
        try DateUtil.validateIso(req.date, today: today)
        guard (1...600).contains(req.minutes) else { throw XCXError.invalidArgs("跳舞时长应在 1~600 分钟之间") }
        let existing = try db.prepare("SELECT photo_keys FROM dances WHERE id = ?;")
        existing.bind(1, Int64(req.id))
        guard existing.step() == SQLITE_ROW else { throw XCXError.notFound("跳舞记录不存在: \(req.id)") }
        let oldPhotoKeysRaw = existing.columnText(0)

        var newPhotoKeysJSON = oldPhotoKeysRaw
        var addedKeys: [String] = []
        var staleKeys: [String] = []
        if req.keptPhotoUrls != nil || req.newPhotos != nil {
            let oldKeys = Set(decodeJSONArray(oldPhotoKeysRaw))
            let keptKeys: [String] = (req.keptPhotoUrls ?? []).compactMap { url in
                guard url.hasPrefix("./blobs/") else { return nil }
                let key = String(url.dropFirst("./blobs/".count))
                return oldKeys.contains(key) ? key : nil
            }
            let keptSet = Set(keptKeys)
            staleKeys = Array(oldKeys.subtracting(keptSet))
            addedKeys = try putPhotos(req.newPhotos ?? [], existingCount: keptKeys.count)
            let allKeys = Array((keptKeys + addedKeys).prefix(Self.maxPhotosPerRecord))
            newPhotoKeysJSON = encodeJSONArray(allKeys)
        }

        do {
            let upd = try db.prepare("""
                UPDATE dances SET date = ?, minutes = ?, studio = COALESCE(?, studio), city = COALESCE(?, city),
                    address = COALESCE(?, address), style = COALESCE(?, style), time_text = COALESCE(?, time_text),
                    note = COALESCE(?, note), photo_keys = ?
                WHERE id = ?;
                """)
            upd.bind(1, req.date); upd.bind(2, req.minutes); upd.bindOptional(3, req.studio); upd.bindOptional(4, req.city)
            upd.bindOptional(5, req.address); upd.bindOptional(6, req.style); upd.bindOptional(7, req.timeText)
            upd.bindOptional(8, req.note); upd.bind(9, newPhotoKeysJSON); upd.bind(10, Int64(req.id))
            guard upd.step() == SQLITE_DONE else { throw XCXError.database("更新跳舞记录失败") }
        } catch {
            for key in addedKeys { try? blobs.delete(key) }
            throw error
        }
        for staleKey in staleKeys { try? blobs.delete(staleKey) }
        return OkResponse(ok: true)
    }

    // MARK: - Moods

    /// REQUIRED FIX (this task item 3b / spec §4, and the confirmed bug at
    /// actions.ts:498): the standalone version does
    /// `DELETE FROM moods WHERE date=?` before every insert, so a same-day second
    /// mood silently destroys the first one. This port does a bare INSERT --
    /// multiple moods per day coexist, ordered by createdAt.
    public func addMood(_ req: AddMoodRequest, today: String) throws -> AddMoodResponse {
        try DateUtil.validateIso(req.date, today: today)
        let createdAt = DateUtil.nowMillis()
        let ins = try db.prepare("INSERT INTO moods (date, word, note, created_at) VALUES (?, ?, ?, ?);")
        ins.bind(1, req.date); ins.bind(2, req.word); ins.bind(3, req.note ?? ""); ins.bind(4, createdAt)
        guard ins.step() == SQLITE_DONE else { throw XCXError.database("插入心情失败") }
        return AddMoodResponse(id: Int(db.lastInsertRowId()), createdAt: createdAt)
    }

    public func deleteMood(_ req: DeleteMoodRequest) throws -> OkResponse {
        let del = try db.prepare("DELETE FROM moods WHERE id = ?;")
        del.bind(1, Int64(req.id))
        guard del.step() == SQLITE_DONE else { throw XCXError.database("删除心情失败") }
        return OkResponse(ok: true)
    }

    public func updateMood(_ req: UpdateMoodRequest, today: String) throws -> OkResponse {
        try DateUtil.validateIso(req.date, today: today)
        guard !req.word.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw XCXError.invalidArgs("心情关键词不能为空")
        }
        let existing = try db.prepare("SELECT id FROM moods WHERE id = ?;")
        existing.bind(1, Int64(req.id))
        guard existing.step() == SQLITE_ROW else { throw XCXError.notFound("心情记录不存在: \(req.id)") }
        let upd = try db.prepare("UPDATE moods SET date = ?, word = ?, note = COALESCE(?, note) WHERE id = ?;")
        upd.bind(1, req.date); upd.bind(2, req.word); upd.bindOptional(3, req.note); upd.bind(4, Int64(req.id))
        guard upd.step() == SQLITE_DONE else { throw XCXError.database("更新心情记录失败") }
        return OkResponse(ok: true)
    }

    // MARK: - Custom provinces

    public func addCustomProv(_ req: AddCustomProvRequest) throws -> OkResponse {
        let ins = try db.prepare("INSERT INTO custom_provs (key, short, full) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET short = excluded.short, full = excluded.full;")
        ins.bind(1, req.key); ins.bind(2, req.short); ins.bind(3, req.full)
        guard ins.step() == SQLITE_DONE else { throw XCXError.database("保存自定义省份失败") }
        return OkResponse(ok: true)
    }

    // MARK: - Today's card draw
    // NEW in this port (this task item 3f / field-alignment note): persists the
    // one-draw-per-local-day rule so a relaunch or repeat tap on the same device
    // day doesn't redraw. `date` is caller-supplied (the device's local natural
    // day, computed by DateUtil at the call site) and is the sole key -- a second
    // call with the SAME date always returns the first result unmodified,
    // regardless of what faceIndex/name/moodWord the second call passes.
    public func drawTodayCard(_ req: DrawTodayCardRequest, today: String) throws -> DrawTodayCardResponse {
        try DateUtil.validateIso(req.date, today: today)
        return try db.transaction {
            if let existing = try todayDrawRow(for: req.date) {
                return DrawTodayCardResponse(date: existing.date, faceIndex: existing.faceIndex, name: existing.name, moodWord: existing.moodWord, alreadyDrawn: true)
            }
            guard (0..<30).contains(req.faceIndex) else { throw XCXError.invalidArgs("今日卡索引超出范围") }
            let moodWord = req.moodWord ?? ""
            let ins = try db.prepare("INSERT INTO today_draws (date, face_index, name, mood_word, created_at) VALUES (?, ?, ?, ?, ?);")
            ins.bind(1, req.date); ins.bind(2, req.faceIndex); ins.bind(3, req.name); ins.bind(4, moodWord)
            ins.bind(5, DateUtil.nowMillis())
            guard ins.step() == SQLITE_DONE else { throw XCXError.database("保存今日抽卡状态失败") }
            if try cardID(iso: req.date, faceIndex: req.faceIndex, moodWord: moodWord) == nil {
                _ = try insertCard(iso: req.date, faceIndex: req.faceIndex, name: req.name, tags: "[]", moodWord: moodWord)
            }
            return DrawTodayCardResponse(date: req.date, faceIndex: req.faceIndex, name: req.name, moodWord: moodWord, alreadyDrawn: false)
        }
    }

    // MARK: - Backup (ZIP export / inspect / restore)
    //
    // Archive layout: manifest.json (counts + exportedAtMs) + backup.json
    // (every row of all 7 data tables, full fields) + blobs/<key> for every
    // shop photo referenced. Export/restore never touch `meta` keys other
    // than the three `last_backup_*` tracking keys (see recordBackupSuccess).

    private struct BackupManifest: Codable {
        let version: Int
        let exportedAtMs: Int64
        let shopCount: Int
        let wishCount: Int
        let cardCount: Int
        let danceCount: Int
        let moodCount: Int
        let customProvCount: Int
        let todayDrawCount: Int
    }

    private struct BackupShopRow: Codable {
        let id: Int; let name: String; let prov: String; let city: String; let address: String
        let cat: String; let stars: Int; let date: String; let note: String
        let photoKey: String?; let isSeed: Bool; let createdAt: Int64
        /// Absent in a v1 backup (decodes to []) -- new in phase 2.
        var dishes: [String]? = nil
        var photoKeys: [String]? = nil
    }
    private struct BackupWishRow: Codable {
        let id: Int; let name: String; let city: String; let prov: String; let address: String
        let note: String; let isSeed: Bool; let createdAt: Int64
    }
    private struct BackupCardRow: Codable {
        let id: Int; let faceIndex: Int; let name: String; let iso: String; let tags: String
        let moodWord: String; let isSeed: Bool; let createdAt: Int64
    }
    private struct BackupDanceRow: Codable {
        let id: Int; let date: String; let minutes: Int; let studio: String; let style: String
        let timeText: String; let note: String; let isSeed: Bool; let address: String; let city: String
        let createdAt: Int64
        /// Absent in a v1 backup (decodes to []) -- new in phase 2.
        var photoKeys: [String]? = nil
    }
    private struct BackupMoodRow: Codable {
        let id: Int; let date: String; let word: String; let note: String; let createdAt: Int64
    }
    private struct BackupProvRow: Codable { let key: String; let short: String; let full: String }
    private struct BackupTodayDrawRow: Codable {
        let date: String; let faceIndex: Int; let name: String; let moodWord: String; let createdAt: Int64
    }
    private struct BackupPayload: Codable {
        let shops: [BackupShopRow]
        let wishlist: [BackupWishRow]
        let cards: [BackupCardRow]
        let dances: [BackupDanceRow]
        let moods: [BackupMoodRow]
        let customProvs: [BackupProvRow]
        let todayDraws: [BackupTodayDrawRow]
    }

    private func fetchBackupPayload() throws -> BackupPayload {
        var shops: [BackupShopRow] = []
        let shopStmt = try db.prepare("SELECT id, name, prov, city, address, cat, stars, date, note, photo_key, is_seed, created_at, dishes, photo_keys FROM shops ORDER BY id;")
        while shopStmt.step() == SQLITE_ROW {
            shops.append(BackupShopRow(
                id: shopStmt.columnInt(0), name: shopStmt.columnText(1), prov: shopStmt.columnText(2), city: shopStmt.columnText(3),
                address: shopStmt.columnText(4), cat: shopStmt.columnText(5), stars: shopStmt.columnInt(6), date: shopStmt.columnText(7),
                note: shopStmt.columnText(8), photoKey: shopStmt.columnTextOptional(9), isSeed: shopStmt.columnInt(10) != 0,
                createdAt: shopStmt.columnInt64(11), dishes: decodeJSONArray(shopStmt.columnText(12)), photoKeys: decodeJSONArray(shopStmt.columnText(13))
            ))
        }
        var wishlist: [BackupWishRow] = []
        let wishStmt = try db.prepare("SELECT id, name, city, prov, address, note, is_seed, created_at FROM wishlist ORDER BY id;")
        while wishStmt.step() == SQLITE_ROW {
            wishlist.append(BackupWishRow(
                id: wishStmt.columnInt(0), name: wishStmt.columnText(1), city: wishStmt.columnText(2), prov: wishStmt.columnText(3),
                address: wishStmt.columnText(4), note: wishStmt.columnText(5), isSeed: wishStmt.columnInt(6) != 0,
                createdAt: wishStmt.columnInt64(7)
            ))
        }
        var cards: [BackupCardRow] = []
        let cardStmt = try db.prepare("SELECT id, face_index, name, iso, tags, mood_word, is_seed, created_at FROM cards ORDER BY id;")
        while cardStmt.step() == SQLITE_ROW {
            cards.append(BackupCardRow(
                id: cardStmt.columnInt(0), faceIndex: cardStmt.columnInt(1), name: cardStmt.columnText(2), iso: cardStmt.columnText(3),
                tags: cardStmt.columnText(4), moodWord: cardStmt.columnText(5), isSeed: cardStmt.columnInt(6) != 0,
                createdAt: cardStmt.columnInt64(7)
            ))
        }
        var dances: [BackupDanceRow] = []
        let danceStmt = try db.prepare("SELECT id, date, minutes, studio, style, time_text, note, is_seed, address, city, created_at, photo_keys FROM dances ORDER BY id;")
        while danceStmt.step() == SQLITE_ROW {
            dances.append(BackupDanceRow(
                id: danceStmt.columnInt(0), date: danceStmt.columnText(1), minutes: danceStmt.columnInt(2), studio: danceStmt.columnText(3),
                style: danceStmt.columnText(4), timeText: danceStmt.columnText(5), note: danceStmt.columnText(6),
                isSeed: danceStmt.columnInt(7) != 0, address: danceStmt.columnText(8), city: danceStmt.columnText(9),
                createdAt: danceStmt.columnInt64(10), photoKeys: decodeJSONArray(danceStmt.columnText(11))
            ))
        }
        var moods: [BackupMoodRow] = []
        let moodStmt = try db.prepare("SELECT id, date, word, note, created_at FROM moods ORDER BY id;")
        while moodStmt.step() == SQLITE_ROW {
            moods.append(BackupMoodRow(
                id: moodStmt.columnInt(0), date: moodStmt.columnText(1), word: moodStmt.columnText(2),
                note: moodStmt.columnText(3), createdAt: moodStmt.columnInt64(4)
            ))
        }
        var customProvs: [BackupProvRow] = []
        let provStmt = try db.prepare("SELECT key, short, full FROM custom_provs ORDER BY key;")
        while provStmt.step() == SQLITE_ROW {
            customProvs.append(BackupProvRow(key: provStmt.columnText(0), short: provStmt.columnText(1), full: provStmt.columnText(2)))
        }
        var todayDraws: [BackupTodayDrawRow] = []
        let drawStmt = try db.prepare("SELECT date, face_index, name, mood_word, created_at FROM today_draws ORDER BY date;")
        while drawStmt.step() == SQLITE_ROW {
            todayDraws.append(BackupTodayDrawRow(
                date: drawStmt.columnText(0), faceIndex: drawStmt.columnInt(1), name: drawStmt.columnText(2),
                moodWord: drawStmt.columnText(3), createdAt: drawStmt.columnInt64(4)
            ))
        }
        return BackupPayload(shops: shops, wishlist: wishlist, cards: cards, dances: dances, moods: moods, customProvs: customProvs, todayDraws: todayDraws)
    }

    /// Builds a complete standard-ZIP backup (manifest.json + backup.json +
    /// blobs/<key> for every referenced shop photo) and returns its raw bytes.
    /// Does not touch `meta` -- callers (the native bridge) record the backup
    /// as successful only once the user actually completes sharing it, via
    /// `recordBackupSuccess`.
    public func exportBackupZipData(nowMs: Int64) throws -> Data {
        let payload = try fetchBackupPayload()
        let manifest = BackupManifest(
            version: 2, exportedAtMs: nowMs,
            shopCount: payload.shops.count, wishCount: payload.wishlist.count, cardCount: payload.cards.count,
            danceCount: payload.dances.count, moodCount: payload.moods.count, customProvCount: payload.customProvs.count,
            todayDrawCount: payload.todayDraws.count
        )
        var entries: [BackupArchive.Entry] = []
        entries.append(BackupArchive.Entry(name: "manifest.json", data: try JSONEncoder().encode(manifest)))
        entries.append(BackupArchive.Entry(name: "backup.json", data: try JSONEncoder().encode(payload)))
        // Pack every shop and dance photo, deduplicated by key, so a key
        // referenced from more than one place (legacy photo_key plus
        // photo_keys) is only written once.
        var packedKeys = Set<String>()
        func pack(_ key: String) throws {
            guard packedKeys.insert(key).inserted else { return }
            guard let blob = try blobs.read(key) else { return }
            entries.append(BackupArchive.Entry(name: "blobs/\(key)", data: blob.data))
        }
        for shop in payload.shops {
            if let key = shop.photoKey { try pack(key) }
            for key in shop.photoKeys ?? [] { try pack(key) }
        }
        for dance in payload.dances {
            for key in dance.photoKeys ?? [] { try pack(key) }
        }
        return BackupArchive.build(entries)
    }

    /// Validates a candidate backup file (structure + that every referenced
    /// shop photo is actually present in the archive) WITHOUT writing
    /// anything, so the caller can show a confirmation dialog first.
    public func inspectBackupZipData(_ data: Data) throws -> BackupInspection {
        let (_, payload, entries) = try decodeBackupArchive(data)
        var totalBytes: Int64 = 0
        var blobCount = 0
        for (name, entryData) in entries where name.hasPrefix("blobs/") {
            blobCount += 1
            totalBytes += Int64(entryData.count)
        }
        guard let manifestData = entries["manifest.json"] else { throw BackupArchive.ArchiveError.notFound("manifest.json") }
        let manifest = try JSONDecoder().decode(BackupManifest.self, from: manifestData)
        return BackupInspection(
            shopCount: payload.shops.count, wishCount: payload.wishlist.count, cardCount: payload.cards.count,
            danceCount: payload.dances.count, moodCount: payload.moods.count, customProvCount: payload.customProvs.count,
            todayDrawCount: payload.todayDraws.count, blobCount: blobCount, totalBytes: totalBytes,
            exportedAtMs: manifest.exportedAtMs
        )
    }

    /// Decodes+validates a backup archive: ZIP structure and CRC32 (done by
    /// BackupArchive.read), JSON shape, and that every shop.photoKey has a
    /// matching `blobs/<key>` entry in the archive (so restore never ends up
    /// with a dangling photo reference).
    private func validatePhotoKey(_ key: String, entries: [String: Data]) throws {
        guard !key.isEmpty, !key.contains("/"), !key.contains("..") else {
            throw XCXError.invalidArgs("非法的图片 key: \(key)")
        }
        guard entries["blobs/\(key)"] != nil else {
            throw XCXError.invalidArgs("备份缺少图片数据: \(key)")
        }
    }

    /// Decodes+validates a backup archive -- both v1 (single shop photo_key,
    /// no dishes/photoKeys) and v2 (multi-dish/multi-photo) packages, since
    /// `BackupShopRow.dishes`/`photoKeys` and `BackupDanceRow.photoKeys`
    /// default to nil (-> []) when absent from the decoded JSON. Validates
    /// ZIP structure+CRC32 (BackupArchive.read), JSON shape, and that every
    /// referenced key -- shop legacy photo_key, shop photo_keys, dance
    /// photo_keys -- is a safe filename with a matching blobs/<key> entry,
    /// so restore never ends up with a dangling or path-traversing reference.
    private func decodeBackupArchive(_ data: Data) throws -> (manifestData: Data, payload: BackupPayload, entries: [String: Data]) {
        let entries = try BackupArchive.read(data)
        guard let manifestData = entries["manifest.json"] else { throw BackupArchive.ArchiveError.notFound("manifest.json") }
        guard let backupData = entries["backup.json"] else { throw BackupArchive.ArchiveError.notFound("backup.json") }
        let payload = try JSONDecoder().decode(BackupPayload.self, from: backupData)
        for shop in payload.shops {
            if let key = shop.photoKey { try validatePhotoKey(key, entries: entries) }
            for key in shop.photoKeys ?? [] { try validatePhotoKey(key, entries: entries) }
        }
        for dance in payload.dances {
            for key in dance.photoKeys ?? [] { try validatePhotoKey(key, entries: entries) }
        }
        return (manifestData, payload, entries)
    }

    /// Restores a validated backup: writes every new blob FIRST (outside any
    /// SQL transaction), then rebuilds the 7 data tables inside one
    /// transaction so a mid-way failure leaves the existing database
    /// untouched. On success, records this moment as the new backup baseline
    /// and deletes blobs that are no longer referenced by any shop.
    public func restoreBackupZipData(_ data: Data, nowMs: Int64) throws -> RestoreResult {
        let (_, payload, entries) = try decodeBackupArchive(data)

        // Snapshot EVERY blob key referenced by the CURRENT database
        // (pre-restore), across both shops and dances -- used both to clean
        // up keys the new data no longer references, and as the rollback
        // safety net below.
        var oldPhotoKeys = Set<String>()
        let oldShopKeysStmt = try db.prepare("SELECT photo_key, photo_keys FROM shops;")
        while oldShopKeysStmt.step() == SQLITE_ROW {
            if let key = oldShopKeysStmt.columnTextOptional(0) { oldPhotoKeys.insert(key) }
            for key in decodeJSONArray(oldShopKeysStmt.columnText(1)) { oldPhotoKeys.insert(key) }
        }
        let oldDanceKeysStmt = try db.prepare("SELECT photo_keys FROM dances;")
        while oldDanceKeysStmt.step() == SQLITE_ROW {
            for key in decodeJSONArray(oldDanceKeysStmt.columnText(0)) { oldPhotoKeys.insert(key) }
        }

        // Write every new blob BEFORE touching the database. Every key that
        // existed before this restore (whether or not the incoming archive
        // overwrites it) is snapshotted FIRST, so a mid-way failure can
        // always restore the pre-restore state exactly -- not just the keys
        // the archive happens to touch.
        var newlyCreatedKeys: [String] = []
        var previousDataByKey: [String: Data] = [:]
        var allRestoredKeys: [String] = []
        func rollbackBlobWrites() {
            for key in newlyCreatedKeys { try? blobs.delete(key) }
            for (key, previous) in previousDataByKey { try? blobs.putRaw(previous, key: key) }
        }
        do {
            for key in oldPhotoKeys {
                guard let existing = try blobs.read(key) else { continue }
                previousDataByKey[key] = existing.data
            }
            for (name, entryData) in entries where name.hasPrefix("blobs/") {
                let key = String(name.dropFirst("blobs/".count))
                if blobs.exists(key) {
                    if previousDataByKey[key] == nil {
                        guard let existing = try blobs.read(key) else {
                            throw XCXError.database("读取现有照片失败，无法安全恢复: \(key)")
                        }
                        previousDataByKey[key] = existing.data
                    }
                } else if !newlyCreatedKeys.contains(key) {
                    newlyCreatedKeys.append(key)
                }
                try blobs.putRaw(entryData, key: key)
                allRestoredKeys.append(key)
            }
        } catch {
            rollbackBlobWrites()
            throw error
        }

        do {
            try db.transaction {
                for table in ["shops", "wishlist", "cards", "dances", "moods", "custom_provs", "today_draws"] {
                    try db.exec("DELETE FROM \(table);")
                }
                // The rows below re-insert EXPLICIT ids from the backup, but
                // SQLite's autoincrement bookkeeping (sqlite_sequence) still
                // holds whatever the max id was before this restore wiped the
                // tables. Without clearing it, a later plain `addShop`/
                // `addDance` etc. (which lets SQLite assign the id) could
                // collide with -- or at best needlessly skip ahead of -- the
                // ids restored here. custom_provs/today_draws have no
                // autoincrement id column, so they are intentionally omitted.
                try db.exec("DELETE FROM sqlite_sequence WHERE name IN ('shops','wishlist','cards','dances','moods');")
                for shop in payload.shops {
                    let ins = try db.prepare("""
                        INSERT INTO shops (id, name, prov, city, address, cat, stars, date, note, photo_key, is_seed, created_at, dishes, photo_keys)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                        """)
                    ins.bind(1, shop.id); ins.bind(2, shop.name); ins.bind(3, shop.prov); ins.bind(4, shop.city)
                    ins.bind(5, shop.address); ins.bind(6, shop.cat); ins.bind(7, shop.stars); ins.bind(8, shop.date)
                    ins.bind(9, shop.note); ins.bindOptional(10, shop.photoKey); ins.bind(11, shop.isSeed ? 1 : 0)
                    ins.bind(12, shop.createdAt); ins.bind(13, encodeJSONArray(shop.dishes ?? [])); ins.bind(14, encodeJSONArray(shop.photoKeys ?? []))
                    guard ins.step() == SQLITE_DONE else { throw XCXError.database("恢复店铺记录失败") }
                }
                for wish in payload.wishlist {
                    let ins = try db.prepare("""
                        INSERT INTO wishlist (id, name, city, prov, address, note, is_seed, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?);
                        """)
                    ins.bind(1, wish.id); ins.bind(2, wish.name); ins.bind(3, wish.city); ins.bind(4, wish.prov)
                    ins.bind(5, wish.address); ins.bind(6, wish.note); ins.bind(7, wish.isSeed ? 1 : 0); ins.bind(8, wish.createdAt)
                    guard ins.step() == SQLITE_DONE else { throw XCXError.database("恢复想吃清单失败") }
                }
                for card in payload.cards {
                    let ins = try db.prepare("""
                        INSERT INTO cards (id, face_index, name, iso, tags, mood_word, is_seed, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?);
                        """)
                    ins.bind(1, card.id); ins.bind(2, card.faceIndex); ins.bind(3, card.name); ins.bind(4, card.iso)
                    ins.bind(5, card.tags); ins.bind(6, card.moodWord); ins.bind(7, card.isSeed ? 1 : 0); ins.bind(8, card.createdAt)
                    guard ins.step() == SQLITE_DONE else { throw XCXError.database("恢复卡片失败") }
                }
                for dance in payload.dances {
                    let ins = try db.prepare("""
                        INSERT INTO dances (id, date, minutes, studio, style, time_text, note, is_seed, address, city, created_at, photo_keys)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                        """)
                    ins.bind(1, dance.id); ins.bind(2, dance.date); ins.bind(3, dance.minutes); ins.bind(4, dance.studio)
                    ins.bind(5, dance.style); ins.bind(6, dance.timeText); ins.bind(7, dance.note); ins.bind(8, dance.isSeed ? 1 : 0)
                    ins.bind(9, dance.address); ins.bind(10, dance.city); ins.bind(11, dance.createdAt); ins.bind(12, encodeJSONArray(dance.photoKeys ?? []))
                    guard ins.step() == SQLITE_DONE else { throw XCXError.database("恢复跳舞记录失败") }
                }
                for mood in payload.moods {
                    let ins = try db.prepare("INSERT INTO moods (id, date, word, note, created_at) VALUES (?, ?, ?, ?, ?);")
                    ins.bind(1, mood.id); ins.bind(2, mood.date); ins.bind(3, mood.word); ins.bind(4, mood.note); ins.bind(5, mood.createdAt)
                    guard ins.step() == SQLITE_DONE else { throw XCXError.database("恢复心情失败") }
                }
                for prov in payload.customProvs {
                    let ins = try db.prepare("INSERT INTO custom_provs (key, short, full) VALUES (?, ?, ?);")
                    ins.bind(1, prov.key); ins.bind(2, prov.short); ins.bind(3, prov.full)
                    guard ins.step() == SQLITE_DONE else { throw XCXError.database("恢复省份失败") }
                }
                for draw in payload.todayDraws {
                    let ins = try db.prepare("INSERT INTO today_draws (date, face_index, name, mood_word, created_at) VALUES (?, ?, ?, ?, ?);")
                    ins.bind(1, draw.date); ins.bind(2, draw.faceIndex); ins.bind(3, draw.name); ins.bind(4, draw.moodWord); ins.bind(5, draw.createdAt)
                    guard ins.step() == SQLITE_DONE else { throw XCXError.database("恢复今日抽卡状态失败") }
                }
            }
        } catch {
            rollbackBlobWrites()
            throw error
        }

        // Clean up blobs that were referenced before restore but are not
        // referenced by the restored data (avoid orphaned photo files).
        var newPhotoKeys = Set(payload.shops.compactMap(\.photoKey))
        for shop in payload.shops { for key in shop.photoKeys ?? [] { newPhotoKeys.insert(key) } }
        for dance in payload.dances { for key in dance.photoKeys ?? [] { newPhotoKeys.insert(key) } }
        for staleKey in oldPhotoKeys.subtracting(newPhotoKeys) {
            try? blobs.delete(staleKey)
        }

        let totalBytes = allRestoredKeys.reduce(into: Int64(0)) { sum, key in
            if let blob = try? blobs.read(key) { sum += Int64(blob.data.count) }
        }
        let totalRecords = payload.shops.count + payload.wishlist.count + payload.cards.count + payload.dances.count
            + payload.moods.count + payload.customProvs.count + payload.todayDraws.count
        try recordBackupSuccess(atMs: nowMs, records: totalRecords, bytes: totalBytes)
        return RestoreResult(ok: true, totalRecords: totalRecords)
    }

    // MARK: - Backup/safety bookkeeping (consumed by XCXSafety, not JSON actions)

    /// Current totals across the 7 data tables and all shop-photo blob bytes,
    /// plus the last recorded backup baseline -- everything the native
    /// safety-status check needs in one call.
    public func getBackupMetaStats() throws -> BackupMetaStats {
        var totalRecords = 0
        for table in ["shops", "wishlist", "cards", "dances", "moods", "custom_provs", "today_draws"] {
            let stmt = try db.prepare("SELECT COUNT(*) FROM \(table);")
            guard stmt.step() == SQLITE_ROW else { throw XCXError.database("统计 \(table) 失败") }
            totalRecords += stmt.columnInt(0)
        }
        var totalBlobBytes: Int64 = 0
        var countedKeys = Set<String>()
        func addBytes(forKey key: String) throws {
            guard countedKeys.insert(key).inserted, let blob = try blobs.read(key) else { return }
            totalBlobBytes += Int64(blob.data.count)
        }
        let shopKeysStmt = try db.prepare("SELECT photo_key, photo_keys FROM shops;")
        while shopKeysStmt.step() == SQLITE_ROW {
            if let key = shopKeysStmt.columnTextOptional(0) { try addBytes(forKey: key) }
            for key in decodeJSONArray(shopKeysStmt.columnText(1)) { try addBytes(forKey: key) }
        }
        let danceKeysStmt = try db.prepare("SELECT photo_keys FROM dances;")
        while danceKeysStmt.step() == SQLITE_ROW {
            for key in decodeJSONArray(danceKeysStmt.columnText(0)) { try addBytes(forKey: key) }
        }
        let lastBackupAtMs = (try metaGet("last_backup_at")).flatMap { Int64($0) }
        let lastBackupRecords = (try metaGet("last_backup_records")).flatMap { Int($0) } ?? 0
        let lastBackupBytes = (try metaGet("last_backup_bytes")).flatMap { Int64($0) } ?? 0
        return BackupMetaStats(
            totalRecords: totalRecords, totalBlobBytes: totalBlobBytes,
            lastBackupAtMs: lastBackupAtMs, lastBackupRecords: lastBackupRecords, lastBackupBytes: lastBackupBytes
        )
    }

    /// Records a completed backup (export share-sheet completion, or a
    /// successful restore) as the new baseline for reminder tracking.
    @discardableResult
    public func recordBackupSuccess(atMs: Int64, records: Int, bytes: Int64) throws -> OkResponse {
        try metaSet("last_backup_at", String(atMs))
        try metaSet("last_backup_records", String(records))
        try metaSet("last_backup_bytes", String(bytes))
        return OkResponse(ok: true)
    }

    /// Whether the user has opted in to the sign-expiry and backup reminder
    /// notifications -- persisted in `meta` so the choice survives relaunch.
    /// Both default to `false` (never silently starts scheduling
    /// notifications the user never asked for).
    public func getReminderSettings() throws -> (signReminderOn: Bool, backupReminderOn: Bool) {
        let signOn = (try metaGet("sign_reminder_on")) == "1"
        let backupOn = (try metaGet("backup_reminder_on")) == "1"
        return (signOn, backupOn)
    }

    @discardableResult
    public func setReminderSettings(signReminderOn: Bool?, backupReminderOn: Bool?) throws -> OkResponse {
        if let signReminderOn { try metaSet("sign_reminder_on", signReminderOn ? "1" : "0") }
        if let backupReminderOn { try metaSet("backup_reminder_on", backupReminderOn ? "1" : "0") }
        return OkResponse(ok: true)
    }

}
