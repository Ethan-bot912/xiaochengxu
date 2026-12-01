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
        let stmt = try db.prepare("SELECT id, name, prov, city, address, cat, stars, date, note, photo_key, is_seed FROM shops ORDER BY date DESC, id DESC;")
        var out: [ShopOut] = []
        while stmt.step() == SQLITE_ROW {
            let photoKey = stmt.columnTextOptional(9)
            out.append(ShopOut(
                id: stmt.columnInt(0), name: stmt.columnText(1), prov: stmt.columnText(2), city: stmt.columnText(3),
                address: stmt.columnText(4), cat: stmt.columnText(5), stars: stmt.columnInt(6),
                date: stmt.columnText(7), note: stmt.columnText(8),
                photoUrl: photoKey.map { "./blobs/\($0)" }, isSeed: stmt.columnInt(10) != 0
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
        let stmt = try db.prepare("SELECT id, date, minutes, studio, style, time_text, note, is_seed, address, city FROM dances ORDER BY date DESC, id DESC;")
        var out: [DanceOut] = []
        while stmt.step() == SQLITE_ROW {
            out.append(DanceOut(
                id: stmt.columnInt(0), date: stmt.columnText(1), minutes: stmt.columnInt(2), studio: stmt.columnText(3),
                style: stmt.columnText(4), timeText: stmt.columnText(5), note: stmt.columnText(6),
                isSeed: stmt.columnInt(7) != 0, address: stmt.columnText(8), city: stmt.columnText(9)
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
        var photoKey: String? = nil
        if let b64 = req.photoBase64 {
            guard let data = Data(base64Encoded: b64) else { throw XCXError.invalidArgs("photoBase64 不是合法的 base64") }
            photoKey = try blobs.put(data, contentType: req.photoType ?? "image/jpeg")
        }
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
                INSERT INTO shops (name, prov, city, cat, stars, date, note, photo_key, address, is_seed, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?);
                """)
            ins.bind(1, req.name); ins.bind(2, req.prov); ins.bind(3, req.city); ins.bind(4, req.cat)
            ins.bind(5, req.stars); ins.bind(6, req.date); ins.bind(7, req.note ?? "")
            ins.bindOptional(8, photoKey); ins.bind(9, req.address ?? ""); ins.bind(10, DateUtil.nowMillis())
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
        let existing = try db.prepare("SELECT photo_key FROM shops WHERE id = ?;")
        existing.bind(1, Int64(req.id))
        guard existing.step() == SQLITE_ROW else { throw XCXError.notFound("店铺不存在: \(req.id)") }
        let oldPhotoKey = existing.columnTextOptional(0)

        var newPhotoKey = oldPhotoKey
        if let b64 = req.photoBase64 {
            guard let data = Data(base64Encoded: b64) else { throw XCXError.invalidArgs("photoBase64 不是合法的 base64") }
            newPhotoKey = try blobs.put(data, contentType: req.photoType ?? "image/jpeg")
            if let old = oldPhotoKey { try blobs.delete(old) }
        } else if req.removePhoto == true {
            if let old = oldPhotoKey { try blobs.delete(old) }
            newPhotoKey = nil
        }

        let upd = try db.prepare("""
            UPDATE shops SET name = ?, prov = ?, city = ?, cat = ?, stars = ?, date = ?, note = ?, photo_key = ?,
                address = COALESCE(?, address)
            WHERE id = ?;
            """)
        upd.bind(1, req.name); upd.bind(2, req.prov); upd.bind(3, req.city); upd.bind(4, req.cat)
        upd.bind(5, req.stars); upd.bind(6, req.date); upd.bind(7, req.note ?? "")
        upd.bindOptional(8, newPhotoKey); upd.bindOptional(9, req.address); upd.bind(10, Int64(req.id))
        guard upd.step() == SQLITE_DONE else { throw XCXError.database("更新店铺失败") }
        return OkResponse(ok: true)
    }

    public func deleteShop(_ req: DeleteShopRequest) throws -> OkResponse {
        let sel = try db.prepare("SELECT photo_key FROM shops WHERE id = ?;")
        sel.bind(1, Int64(req.id))
        if sel.step() == SQLITE_ROW, let key = sel.columnTextOptional(0) {
            try blobs.delete(key)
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
        let ins = try db.prepare("""
            INSERT INTO dances (date, minutes, studio, style, time_text, note, address, city, is_seed, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?);
            """)
        ins.bind(1, req.date); ins.bind(2, req.minutes); ins.bind(3, req.studio ?? ""); ins.bind(4, req.style ?? "")
        ins.bind(5, req.timeText ?? ""); ins.bind(6, req.note ?? "")
        ins.bind(7, req.address ?? ""); ins.bind(8, PlaceLookup.normalizeCity(req.city ?? "")); ins.bind(9, DateUtil.nowMillis())
        guard ins.step() == SQLITE_DONE else { throw XCXError.database("插入跳舞记录失败") }
        return AddDanceResponse(id: Int(db.lastInsertRowId()))
    }

    public func deleteDance(_ req: DeleteDanceRequest) throws -> OkResponse {
        let del = try db.prepare("DELETE FROM dances WHERE id = ?;")
        del.bind(1, Int64(req.id))
        guard del.step() == SQLITE_DONE else { throw XCXError.database("删除跳舞记录失败") }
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
}
