import XCTest
import SQLite3
@testable import XCXCore

final class StoreTests: XCTestCase {
    var tmpDir: URL!
    var dbPath: String!
    var db: Database!
    var blobs: FileBlobStore!
    var store: Store!

    override func setUpWithError() throws {
        tmpDir = FileManager.default.temporaryDirectory.appendingPathComponent("xcx-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tmpDir, withIntermediateDirectories: true)
        dbPath = tmpDir.appendingPathComponent("app.db").path
        db = try Database(path: dbPath)
        try Migrations.migrate(db)
        blobs = try FileBlobStore(directory: tmpDir.appendingPathComponent("blobs"))
        store = Store(db: db, blobs: blobs)
    }

    override func tearDownWithError() throws {
        db = nil
        try? FileManager.default.removeItem(at: tmpDir)
    }

    // MARK: - Migration sanity

    func testMigrationReachesVersion5WithExpectedTables() throws {
        XCTAssertEqual(db.userVersion(), 6)
        for table in ["meta", "shops", "wishlist", "cards", "dances", "moods", "custom_provs", "today_draws"] {
            let stmt = try db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?;")
            stmt.bind(1, table)
            XCTAssertEqual(stmt.step(), SQLITE_ROW, "表 \(table) 应存在")
        }
        for table in ["shops", "wishlist", "dances"] {
            let stmt = try db.prepare("SELECT type, [notnull], dflt_value FROM pragma_table_info(?) WHERE name = 'address';")
            stmt.bind(1, table)
            XCTAssertEqual(stmt.step(), SQLITE_ROW, table)
            XCTAssertEqual(stmt.columnText(0), "TEXT")
            XCTAssertEqual(stmt.columnInt(1), 1)
            XCTAssertEqual(stmt.columnText(2), "''")
        }
    }

    func testMigratingVersion3PreservesRecordsAndAppliesEmptyAddresses() throws {
        let old = try Database(path: tmpDir.appendingPathComponent("v3.db").path)
        try old.exec(Migrations.v1)
        try old.exec(Migrations.v2)
        try old.exec(Migrations.v3)
        try old.setUserVersion(3)
        try old.exec("""
            INSERT INTO shops (id, name, prov, city, date, created_at)
            VALUES (7, '老店', '广东', '广州', '2026-11-30', 0);
            INSERT INTO wishlist (id, name, city, prov, created_at)
            VALUES (8, '想试的店', '长沙', '湖南', 0);
            INSERT INTO dances (id, date, studio, minutes, created_at)
            VALUES (9, '2026-11-30', '老舞房', 85, 0);
            INSERT INTO today_draws (date, face_index, name, mood_word, created_at)
            VALUES ('2026-11-30', 2, '小橙', '开心', 0);
            """)

        try Migrations.migrate(old)
        try Migrations.migrate(old)
        XCTAssertEqual(old.userVersion(), 6)
        let state = try Store(db: old, blobs: blobs).getState(today: "2026-11-30")
        XCTAssertEqual(state.shops.first?.id, 7)
        XCTAssertEqual(state.shops.first?.name, "老店")
        XCTAssertEqual(state.shops.first?.address, "")
        XCTAssertEqual(state.wishlist.first?.id, 8)
        XCTAssertEqual(state.wishlist.first?.prov, "湖南")
        XCTAssertEqual(state.wishlist.first?.address, "")
        XCTAssertEqual(state.dances.first?.id, 9)
        XCTAssertEqual(state.dances.first?.minutes, 85)
        XCTAssertEqual(state.dances.first?.address, "")
        XCTAssertEqual(state.dances.first?.city, "")
        XCTAssertEqual(state.todayDraw?.faceIndex, 2)
    }

    func testMigratingVersion4PreservesDanceAddressAndAddsEmptyCity() throws {
        let old = try Database(path: tmpDir.appendingPathComponent("v4.db").path)
        try old.exec(Migrations.v1)
        try old.exec(Migrations.v2)
        try old.exec(Migrations.v3)
        try old.exec(Migrations.v4)
        try old.setUserVersion(4)
        try old.exec("INSERT INTO dances (id, date, studio, address, created_at) VALUES (12, '2026-11-30', '老舞房', '南山区橙子路8号', 0);")

        try Migrations.migrate(old)
        try Migrations.migrate(old)
        XCTAssertEqual(old.userVersion(), 6)
        let dance = try XCTUnwrap(Store(db: old, blobs: blobs).getState(today: "2026-11-30").dances.first)
        XCTAssertEqual(dance.id, 12)
        XCTAssertEqual(dance.studio, "老舞房")
        XCTAssertEqual(dance.address, "南山区橙子路8号")
        XCTAssertEqual(dance.city, "")
    }

    // MARK: - Empty on first launch (spec §2/§10)

    func testFreshDatabaseIsStrictlyEmpty() throws {
        let state = try store.getState(today: "2026-11-30")
        XCTAssertTrue(state.shops.isEmpty)
        XCTAssertTrue(state.wishlist.isEmpty)
        XCTAssertTrue(state.cards.isEmpty)
        XCTAssertTrue(state.dances.isEmpty)
        XCTAssertTrue(state.moods.isEmpty)
        XCTAssertNil(state.todayDraw)
    }

    func testImportSeedNeverWritesDemoRows() throws {
        let r1 = try store.importSeed()
        XCTAssertTrue(r1.ok)
        XCTAssertFalse(r1.already)
        let r2 = try store.importSeed()
        XCTAssertTrue(r2.ok)
        XCTAssertTrue(r2.already)
        let state = try store.getState(today: "2026-11-30")
        XCTAssertTrue(state.shops.isEmpty, "importSeed 必须不写入任何演示行")
        XCTAssertTrue(state.cards.isEmpty)
        XCTAssertTrue(state.wishlist.isEmpty)
        XCTAssertTrue(state.dances.isEmpty)
        XCTAssertTrue(state.moods.isEmpty)
    }

    // MARK: - Update actions

    func testUpdateWishChangesFieldsAndRejectsMissingId() throws {
        let wish = try store.addWish(AddWishRequest(name: "老店", city: "广州", prov: "广东", note: "旧备注"))
        _ = try store.updateWish(UpdateWishRequest(id: wish.id, name: "新店名", city: "深圳", note: "新备注"))
        let state = try store.getState(today: "2026-11-30")
        let updated = try XCTUnwrap(state.wishlist.first { $0.id == wish.id })
        XCTAssertEqual(updated.name, "新店名")
        XCTAssertEqual(updated.city, "深圳")
        XCTAssertEqual(updated.prov, "广东", "未传 prov 应保持原值")
        XCTAssertEqual(updated.note, "新备注")

        XCTAssertThrowsError(try store.updateWish(UpdateWishRequest(id: wish.id + 999, name: "不存在"))) { error in
            XCTAssertEqual(error as? XCXError, .notFound("想吃清单记录不存在: \(wish.id + 999)"))
        }
    }

    func testUpdateDanceValidatesMinutesDateAndPartialFields() throws {
        let dance = try store.addDance(AddDanceRequest(date: "2026-11-28", minutes: 60, studio: "旧舞房", style: "Jazz"), today: "2026-11-30")
        _ = try store.updateDance(UpdateDanceRequest(id: dance.id, date: "2026-11-29", minutes: 90, studio: "新舞房"), today: "2026-11-30")
        var state = try store.getState(today: "2026-11-30")
        var updated = try XCTUnwrap(state.dances.first { $0.id == dance.id })
        XCTAssertEqual(updated.date, "2026-11-29")
        XCTAssertEqual(updated.minutes, 90)
        XCTAssertEqual(updated.studio, "新舞房")
        XCTAssertEqual(updated.style, "Jazz", "未传 style 应保持原值")

        XCTAssertThrowsError(try store.updateDance(UpdateDanceRequest(id: dance.id, date: "2026-11-29", minutes: 0), today: "2026-11-30")) { error in
            XCTAssertEqual(error as? XCXError, .invalidArgs("跳舞时长应在 1~600 分钟之间"))
        }
        XCTAssertThrowsError(try store.updateDance(UpdateDanceRequest(id: dance.id, date: "2026-12-01", minutes: 60), today: "2026-11-30")) { error in
            XCTAssertEqual(error as? XCXError, .futureDate)
        }
        state = try store.getState(today: "2026-11-30")
        updated = try XCTUnwrap(state.dances.first { $0.id == dance.id })
        XCTAssertEqual(updated.date, "2026-11-29", "校验失败不应改动已保存的记录")
    }

    func testUpdateMoodChangesWordAndRejectsFutureDate() throws {
        let mood = try store.addMood(AddMoodRequest(date: "2026-11-29", word: "平静", note: "旧"), today: "2026-11-30")
        _ = try store.updateMood(UpdateMoodRequest(id: mood.id, date: "2026-11-30", word: "开心"), today: "2026-11-30")
        let state = try store.getState(today: "2026-11-30")
        let updated = try XCTUnwrap(state.moods.first { $0.id == mood.id })
        XCTAssertEqual(updated.word, "开心")
        XCTAssertEqual(updated.date, "2026-11-30")
        XCTAssertEqual(updated.note, "旧", "未传 note 应保持原值")

        XCTAssertThrowsError(try store.updateMood(UpdateMoodRequest(id: mood.id, date: "2026-12-01", word: "开心"), today: "2026-11-30")) { error in
            XCTAssertEqual(error as? XCXError, .futureDate)
        }
    }

    // MARK: - Backup export / inspect / restore

    func testExportBackupRoundTripsThroughInspectAndRestore() throws {
        let shop = try store.addShop(AddShopRequest(name: "橙子店", prov: "广东", city: "广州", cat: "other", stars: 4, date: "2026-11-29",
                                                      photoBase64: Data("fake-photo-bytes".utf8).base64EncodedString(), photoType: "image/jpeg"), today: "2026-11-30")
        _ = try store.addMood(AddMoodRequest(date: "2026-11-29", word: "开心"), today: "2026-11-30")
        _ = try store.addWish(AddWishRequest(name: "想吃的店", city: "深圳"))

        let exported = try store.exportBackupZipData(nowMs: 1_000)
        let inspection = try store.inspectBackupZipData(exported)
        XCTAssertEqual(inspection.shopCount, 1)
        XCTAssertEqual(inspection.wishCount, 1)
        XCTAssertEqual(inspection.moodCount, 1)
        XCTAssertEqual(inspection.blobCount, 1)
        XCTAssertGreaterThan(inspection.totalBytes, 0)

        // Mutate the live DB so restore has something to actually replace.
        _ = try store.deleteWish(DeleteWishRequest(id: try XCTUnwrap(store.getState(today: "2026-11-30").wishlist.first?.id)))
        _ = try store.addShop(AddShopRequest(name: "会被清掉的店", prov: "湖南", city: "长沙", cat: "other", stars: 3, date: "2026-11-29"), today: "2026-11-30")

        let result = try store.restoreBackupZipData(exported, nowMs: 2_000)
        XCTAssertTrue(result.ok)
        XCTAssertEqual(result.totalRecords, inspection.totalRecords)

        let state = try store.getState(today: "2026-11-30")
        XCTAssertEqual(state.shops.count, 1)
        XCTAssertEqual(state.shops.first?.id, shop.id)
        XCTAssertEqual(state.shops.first?.name, "橙子店")
        XCTAssertNotNil(state.shops.first?.photoUrl)
        XCTAssertEqual(state.wishlist.count, 1)
        XCTAssertEqual(state.wishlist.first?.name, "想吃的店")

        let stats = try store.getBackupMetaStats()
        XCTAssertEqual(stats.lastBackupAtMs, 2_000)
        XCTAssertEqual(stats.totalRecords, inspection.totalRecords)
        XCTAssertGreaterThan(stats.totalBlobBytes, 0)
    }

    func testRestoreBackupPreservesOverwrittenPhotoBytesOnRollback() throws {
        let originalBytes = Data("original-photo-bytes".utf8)
        let shop = try store.addShop(AddShopRequest(name: "老照片店", prov: "广东", city: "广州", cat: "other", stars: 4, date: "2026-11-29",
                                                      photoBase64: originalBytes.base64EncodedString(), photoType: "image/jpeg"), today: "2026-11-30")

        // Discover the real photo_key Store assigned by decoding our own
        // export -- avoids depending on any Store-private type from this test.
        let goodExport = try store.exportBackupZipData(nowMs: 1_000)
        let goodEntries = try BackupArchive.read(goodExport)
        let goodBackupJSON = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(goodEntries["backup.json"])) as? [String: Any])
        let goodShops = try XCTUnwrap(goodBackupJSON["shops"] as? [[String: Any]])
        let photoKey = try XCTUnwrap(goodShops.first { ($0["id"] as? Int) == shop.id }?["photoKey"] as? String)

        // Craft a backup that (a) reuses that SAME photo key with DIFFERENT
        // photo bytes, and (b) has two shop rows sharing one id, so the
        // transactional table rebuild fails on the second INSERT. The blob
        // write for the shared key happens before that failure, so this
        // exercises the "key already existed before restore" rollback path
        // -- the old photo bytes must survive untouched, not be deleted.
        let overwriteBytes = Data("overwritten-photo-bytes".utf8)
        func maliciousShopDict(id: Int) -> [String: Any] {
            [
                "id": id, "name": "冒牌店", "prov": "广东", "city": "广州", "address": "",
                "cat": "other", "stars": 3, "date": "2026-11-29", "note": "",
                "photoKey": photoKey, "isSeed": false, "createdAt": Int64(0),
            ]
        }
        let backupDict: [String: Any] = [
            "shops": [maliciousShopDict(id: shop.id), maliciousShopDict(id: shop.id)],
            "wishlist": [], "cards": [], "dances": [], "moods": [], "customProvs": [], "todayDraws": [],
        ]
        let manifestDict: [String: Any] = [
            "version": 1, "exportedAtMs": Int64(3_000), "shopCount": 2, "wishCount": 0, "cardCount": 0,
            "danceCount": 0, "moodCount": 0, "customProvCount": 0, "todayDrawCount": 0,
        ]
        let malicious = BackupArchive.build([
            BackupArchive.Entry(name: "manifest.json", data: try JSONSerialization.data(withJSONObject: manifestDict)),
            BackupArchive.Entry(name: "backup.json", data: try JSONSerialization.data(withJSONObject: backupDict)),
            BackupArchive.Entry(name: "blobs/\(photoKey)", data: overwriteBytes),
        ])

        XCTAssertThrowsError(try store.restoreBackupZipData(malicious, nowMs: 4_000))

        // The old photo bytes must still be there untouched: not deleted
        // (it wasn't a newly-created key) and not left as the attacker's
        // overwritten bytes (rolled back to the snapshot taken before write).
        let afterExport = try store.exportBackupZipData(nowMs: 5_000)
        let afterEntries = try BackupArchive.read(afterExport)
        let afterPhotoData = try XCTUnwrap(afterEntries["blobs/\(photoKey)"])
        XCTAssertEqual(afterPhotoData, originalBytes)

        let state = try store.getState(today: "2026-11-30")
        XCTAssertEqual(state.shops.count, 1, "失败的恢复不应改动现有店铺数据")
        XCTAssertEqual(state.shops.first?.id, shop.id)
    }

    func testRestoreResetsAutoincrementSequenceSoNewRecordsDoNotCollide() throws {
        let shop = try store.addShop(AddShopRequest(name: "旧店", prov: "广东", city: "广州", cat: "other", stars: 4, date: "2026-11-29"), today: "2026-11-30")
        let dance = try store.addDance(AddDanceRequest(date: "2026-11-29", minutes: 30), today: "2026-11-30")

        let exported = try store.exportBackupZipData(nowMs: 1_000)
        _ = try store.restoreBackupZipData(exported, nowMs: 2_000)

        let newShop = try store.addShop(AddShopRequest(name: "新店", prov: "广东", city: "广州", cat: "other", stars: 5, date: "2026-11-29"), today: "2026-11-30")
        let newDance = try store.addDance(AddDanceRequest(date: "2026-11-29", minutes: 45), today: "2026-11-30")

        XCTAssertGreaterThan(newShop.id, shop.id, "恢复后新增店铺应拿到比备份里最大 id 更大的递增 id")
        XCTAssertGreaterThan(newDance.id, dance.id, "恢复后新增跳舞记录应拿到比备份里最大 id 更大的递增 id")

        let state = try store.getState(today: "2026-11-30")
        XCTAssertEqual(state.shops.count, 2)
        XCTAssertEqual(state.dances.count, 2)
    }

    func testRestoreBackupRejectsCorruptedArchiveAndLeavesDatabaseUntouched() throws {
        _ = try store.addShop(AddShopRequest(name: "保留的店", prov: "广东", city: "广州", cat: "other", stars: 5, date: "2026-11-29"), today: "2026-11-30")
        let exported = try store.exportBackupZipData(nowMs: 1_000)

        var corrupted = exported
        // Flip a byte inside the first entry's DATA region, not its local
        // header/filename: the local header (30 bytes) + "manifest.json"
        // (13 bytes) ends at offset 43, so byte 60 is safely inside the
        // manifest.json JSON payload. (Entry lookups key off the CENTRAL
        // directory's filename, so corrupting only the local header's name
        // copy -- as an earlier, now-fixed version of this test did at
        // offset 40 -- goes undetected: CRC32 still matches because the
        // actual bytes checked are the data bytes, not the name bytes.)
        let flipIndex = corrupted.index(corrupted.startIndex, offsetBy: 60)
        corrupted[flipIndex] ^= 0xFF

        XCTAssertThrowsError(try store.inspectBackupZipData(corrupted))
        XCTAssertThrowsError(try store.restoreBackupZipData(corrupted, nowMs: 2_000))

        let state = try store.getState(today: "2026-11-30")
        XCTAssertEqual(state.shops.count, 1, "损坏的备份不应改动现有数据")
        XCTAssertEqual(state.shops.first?.name, "保留的店")
        let stats = try store.getBackupMetaStats()
        XCTAssertNil(stats.lastBackupAtMs, "损坏的恢复不应记录备份成功")
    }

    func testBridgeRepliesMatchClientFields() throws {
        let shop = try rpcData("addShop", args: [
            "name": "橙子店", "prov": "广东", "city": "广州", "cat": "other",
            "date": "2026-11-29", "stars": 4, "address": "橙子路 1 号",
        ])
        XCTAssertEqual(shop["milestone"] as? String, "新点亮一个省啦")
        let secondShop = try rpcData("addShop", args: [
            "name": "第二家店", "prov": "广东", "city": "广州", "cat": "other",
            "date": "2026-11-28", "stars": 3,
        ])
        XCTAssertTrue(secondShop["milestone"] is NSNull)

        let mood = try rpcData("addMood", args: ["date": "2026-11-29", "word": "开心"])
        let savedAt = try XCTUnwrap(mood["createdAt"] as? Int64)
        let state = try rpcData("getState", args: [:])
        XCTAssertEqual(state["seeded"] as? Bool, false)
        XCTAssertTrue(state["todayDraw"] is NSNull)
        let shops = try XCTUnwrap(state["shops"] as? [[String: Any]])
        XCTAssertEqual(shops.first?["id"] as? Int, shop["id"] as? Int)
        XCTAssertTrue(shops.first?["photoUrl"] is NSNull)
        XCTAssertEqual(shops.first?["address"] as? String, "橙子路 1 号")
        let moods = try XCTUnwrap(state["moods"] as? [[String: Any]])
        XCTAssertEqual(moods.first?["createdAt"] as? Int64, savedAt)
    }

    func testAddressesRoundTripAndCanBeClearedOnEdit() throws {
        let shop = try rpcData("addShop", args: [
            "name": "橙子店", "prov": "广东", "city": "广州", "cat": "other",
            "date": "2026-11-30", "stars": 4, "address": "橙子路 1 号",
        ])
        _ = try rpcData("addWish", args: ["name": "想去的店", "address": "橙子路 2 号"])
        _ = try rpcData("addDance", args: ["date": "2026-11-30", "minutes": 60, "city": "深圳市", "address": "橙子路 3 号"])
        var edit: [String: Any] = [
            "id": try XCTUnwrap(shop["id"]), "name": "橙子店", "prov": "广东", "city": "广州",
            "cat": "other", "date": "2026-11-30", "stars": 5,
        ]
        _ = try rpcData("updateShop", args: edit)
        let state = try store.getState(today: "2026-11-30")
        XCTAssertEqual(state.shops.first?.address, "橙子路 1 号")
        XCTAssertEqual(state.wishlist.first?.address, "橙子路 2 号")
        XCTAssertEqual(state.dances.first?.address, "橙子路 3 号")
        XCTAssertEqual(state.dances.first?.city, "深圳")
        edit["address"] = ""
        _ = try rpcData("updateShop", args: edit)
        XCTAssertEqual(try store.getState(today: "2026-11-30").shops.first?.address, "")
    }

    private func rpcData(_ action: String, args: [String: Any]) throws -> [String: Any] {
        let request = try JSONSerialization.data(withJSONObject: ["action": action, "args": args])
        let response = ActionDispatcher(store: store).handle(request, today: "2026-11-30")
        let envelope = try XCTUnwrap(JSONSerialization.jsonObject(with: response) as? [String: Any])
        return try XCTUnwrap(envelope["data"] as? [String: Any], "\(envelope)")
    }

    // MARK: - Same-day multiple moods (required fix, spec §4)

    func testAddMoodSameDayDoesNotOverwritePrevious() throws {
        let a = try store.addMood(AddMoodRequest(date: "2026-11-29", word: "开心", note: "早上"), today: "2026-11-30")
        let b = try store.addMood(AddMoodRequest(date: "2026-11-29", word: "焦虑", note: "晚上"), today: "2026-11-30")
        XCTAssertNotEqual(a.id, b.id)
        let state = try store.getState(today: "2026-11-30")
        let sameDay = state.moods.filter { $0.date == "2026-11-29" }
        XCTAssertEqual(sameDay.count, 2, "同一天的两条心情都必须存在，不能被覆盖")
        XCTAssertTrue(sameDay.contains { $0.word == "开心" && $0.note == "早上" })
        XCTAssertTrue(sameDay.contains { $0.word == "焦虑" && $0.note == "晚上" })
        for m in sameDay { XCTAssertGreaterThan(m.createdAt, 0) }
    }

    func testAddMoodRejectsFutureDate() throws {
        XCTAssertThrowsError(try store.addMood(AddMoodRequest(date: "2026-12-01", word: "期待"), today: "2026-11-30")) { error in
            XCTAssertEqual(error as? XCXError, XCXError.futureDate)
        }
    }

    // MARK: - Wish -> shop conversion (same-transaction insert+delete)

    func testAddShopWithWishIdConvertsAndDeletesWishAtomically() throws {
        let wish = try store.addWish(AddWishRequest(name: "橙子店", city: "广州", prov: "广东", note: "旧备注"))
        let shop = try store.addShop(AddShopRequest(name: "橙子店", prov: "广东", city: "广州", cat: "奶茶", stars: 4, date: "2026-11-29", note: "旧备注", wishId: wish.id), today: "2026-11-30")
        XCTAssertGreaterThan(shop.id, 0)
        let state = try store.getState(today: "2026-11-30")
        XCTAssertEqual(state.shops.first { $0.id == shop.id }?.note, "旧备注")
        XCTAssertFalse(state.wishlist.contains { $0.id == wish.id }, "转化成功后原 wishlist 行必须被删除")
    }

    /// Exercises the exact `Database.transaction` primitive that `addShop`'s
    /// wishId-conversion path runs inside (BEGIN IMMEDIATE / COMMIT / ROLLBACK on
    /// throw). We force the failure directly at the transaction boundary rather
    /// than hunting for an addShop input that happens to make SQLite itself error,
    /// so the rollback guarantee is verified without depending on an incidental
    /// failure mode.
    func testTransactionRollsBackAllWritesOnThrownError() throws {
        struct Boom: Error {}
        XCTAssertThrowsError(try db.transaction { () -> Void in
            let ins = try db.prepare("INSERT INTO shops (name, prov, city, date, created_at) VALUES ('temp','gd','gz','2026-11-29', 0);")
            XCTAssertEqual(ins.step(), SQLITE_DONE)
            throw Boom()
        })
        let count = try db.prepare("SELECT count(*) FROM shops;")
        XCTAssertEqual(count.step(), SQLITE_ROW)
        XCTAssertEqual(count.columnInt(0), 0, "报错后事务必须完整回滚，不留下任何行")
    }

    // MARK: - updateShop + photo lifecycle

    private let tinyPngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUAyXKP/wAAAABJRU5ErkJggg=="

    func testUpdateShopReplacesPhotoAndDeletesOldBlob() throws {
        let add = try store.addShop(AddShopRequest(name: "橙子店", prov: "广东", city: "广州", cat: "other", stars: 3, date: "2026-11-29", photoBase64: tinyPngBase64, photoType: "image/png"), today: "2026-11-30")
        let before = try store.getState(today: "2026-11-30").shops.first { $0.id == add.id }
        guard let oldUrl = before?.photoUrl else { return XCTFail("预期有 photoUrl") }
        let oldKey = String(oldUrl.dropFirst("./blobs/".count))
        XCTAssertTrue(blobs.exists(oldKey))

        _ = try store.updateShop(UpdateShopRequest(id: add.id, name: "橙子店", prov: "广东", city: "广州", cat: "other", stars: 5, date: "2026-11-29", photoBase64: tinyPngBase64, photoType: "image/png"), today: "2026-11-30")

        let after = try store.getState(today: "2026-11-30").shops.first { $0.id == add.id }
        guard let newUrl = after?.photoUrl else { return XCTFail("预期更新后仍有 photoUrl") }
        let newKey = String(newUrl.dropFirst("./blobs/".count))
        XCTAssertNotEqual(oldKey, newKey, "新照片应生成新 key")
        XCTAssertFalse(blobs.exists(oldKey), "旧 blob 必须被删除")
        XCTAssertTrue(blobs.exists(newKey))
        XCTAssertEqual(after?.stars, 5)
    }

    func testUpdateShopRemovePhotoClearsKeyAndDeletesBlob() throws {
        let add = try store.addShop(AddShopRequest(name: "橙子店", prov: "广东", city: "广州", cat: "other", stars: 3, date: "2026-11-29", photoBase64: tinyPngBase64, photoType: "image/png"), today: "2026-11-30")
        let before = try store.getState(today: "2026-11-30").shops.first { $0.id == add.id }
        let oldKey = String((before?.photoUrl ?? "").dropFirst("./blobs/".count))
        XCTAssertTrue(blobs.exists(oldKey))

        _ = try store.updateShop(UpdateShopRequest(id: add.id, name: "橙子店", prov: "广东", city: "广州", cat: "other", stars: 3, date: "2026-11-29", removePhoto: true), today: "2026-11-30")

        let after = try store.getState(today: "2026-11-30").shops.first { $0.id == add.id }
        XCTAssertNil(after?.photoUrl)
        XCTAssertFalse(blobs.exists(oldKey), "清除照片后旧 blob 必须被删除")
    }

    // MARK: - Natural-day card draw limit

    func testCollectingDrawnCardUpdatesTagsInPlaceEvenIfNameChanged() throws {
        let date = "2026-11-30"
        _ = try store.drawTodayCard(DrawTodayCardRequest(date: date, faceIndex: 2, name: "小橙", moodWord: "开心"), today: date)
        let first = try XCTUnwrap(store.getState(today: date).cards.first)
        let second = try store.collectCard(CollectCardRequest(faceIndex: 2, name: "新版卡名", iso: date, tags: ["平静"], moodWord: "开心"))
        XCTAssertEqual(second.id, first.id)
        let cards = try store.getState(today: "2026-11-30").cards
        XCTAssertEqual(cards.count, 1)
        XCTAssertEqual(cards.first?.tags, ["平静"])
        XCTAssertEqual(cards.first?.name, "小橙")
        _ = try store.collectCard(CollectCardRequest(faceIndex: 2, name: "小橙", iso: date, tags: [], moodWord: "开心"))
        XCTAssertEqual(try store.getState(today: date).cards.first?.tags, [])
    }

    func testCollectCardAcceptsFinalIndexAndRejectsOutOfRange() throws {
        let date = "2026-11-30"
        for index in [-1, 30] {
            let request = CollectCardRequest(faceIndex: index, name: "越界", iso: date, tags: [])
            XCTAssertThrowsError(try store.collectCard(request)) {
                XCTAssertEqual($0 as? XCXError, .invalidArgs("今日卡索引超出范围"))
            }
        }
        _ = try store.collectCard(CollectCardRequest(faceIndex: 29, name: "小橙出航", iso: date, tags: []))
        XCTAssertEqual(try store.getState(today: date).cards.map(\.faceIndex), [29])
    }

    func testDrawTodayCardIsIdempotentForSameDay() throws {
        let first = try store.drawTodayCard(DrawTodayCardRequest(date: "2026-11-30", faceIndex: 2, name: "小橙", moodWord: "开心"), today: "2026-11-30")
        XCTAssertFalse(first.alreadyDrawn)
        let collected = try store.getState(today: "2026-11-30").cards
        XCTAssertEqual(collected.count, 1)
        XCTAssertEqual(collected.first?.iso, "2026-11-30")
        XCTAssertEqual(collected.first?.faceIndex, 2)
        XCTAssertEqual(collected.first?.tags, [])
        XCTAssertEqual(collected.first?.moodWord, "开心")
        let second = try store.drawTodayCard(DrawTodayCardRequest(date: "2026-11-30", faceIndex: 9, name: "别的名字", moodWord: "难过"), today: "2026-11-30")
        XCTAssertTrue(second.alreadyDrawn, "同一本地日重复抽卡必须返回已有记录，不重抽")
        XCTAssertEqual(second.faceIndex, 2, "必须返回第一次的结果，不是第二次请求的参数")
        XCTAssertEqual(second.name, "小橙")
        let state = try store.getState(today: "2026-11-30")
        XCTAssertEqual(state.todayDraw?.faceIndex, 2)
        XCTAssertEqual(state.cards, collected)
    }

    func testReplayingDrawAfterDeletionDoesNotRestoreCollection() throws {
        let date = "2026-11-30"
        let request = DrawTodayCardRequest(date: date, faceIndex: 2, name: "小橙")
        _ = try store.drawTodayCard(request, today: date)
        let card = try XCTUnwrap(store.getState(today: date).cards.first)
        _ = try store.deleteCard(DeleteCardRequest(id: card.id))
        XCTAssertTrue(try store.drawTodayCard(request, today: date).alreadyDrawn)
        XCTAssertTrue(try store.getState(today: date).cards.isEmpty)

        let restored = try store.collectCard(CollectCardRequest(faceIndex: 2, name: "小橙", iso: date, tags: ["累"]))
        XCTAssertNotEqual(restored.id, card.id)
        XCTAssertEqual(try store.getState(today: date).cards.first?.tags, ["累"])
    }

    func testDrawRollsBackWhenCollectionCannotBeInserted() throws {
        let date = "2026-11-30"
        try db.exec("CREATE TEMP TRIGGER fail_card_insert BEFORE INSERT ON cards BEGIN SELECT RAISE(ABORT, 'test'); END;")
        XCTAssertThrowsError(try store.drawTodayCard(DrawTodayCardRequest(date: date, faceIndex: 2, name: "小橙"), today: date))
        let state = try store.getState(today: date)
        XCTAssertNil(state.todayDraw)
        XCTAssertTrue(state.cards.isEmpty)
    }

    func testDrawTodayCardAcceptsAllThirtyIndicesAndRejectsOutOfRange() throws {
        let today = "2026-11-30"
        for badIndex in [-1, 30] {
            let request = DrawTodayCardRequest(date: today, faceIndex: badIndex, name: "越界")
            XCTAssertThrowsError(try store.drawTodayCard(request, today: today)) {
                XCTAssertEqual($0 as? XCXError, .invalidArgs("今日卡索引超出范围"))
            }
        }
        XCTAssertNil(try store.getState(today: today).todayDraw)
        for index in 0..<30 {
            let date = String(format: "2026-11-%02d", index + 1)
            let reply = try store.drawTodayCard(DrawTodayCardRequest(date: date, faceIndex: index, name: "第 \(index + 1) 张"), today: today)
            XCTAssertEqual(reply.faceIndex, index)
            XCTAssertEqual(try store.getState(today: date).todayDraw?.faceIndex, index)
        }
    }

    func testDrawTodayCardAllowsNewDrawOnNextDay() throws {
        _ = try store.drawTodayCard(DrawTodayCardRequest(date: "2026-11-30", faceIndex: 2, name: "小橙", moodWord: "开心"), today: "2026-11-30")
        let request = DrawTodayCardRequest(date: "2026-12-01", faceIndex: 7, name: "小桡")
        XCTAssertThrowsError(try store.drawTodayCard(request, today: "2026-11-30")) { error in
            XCTAssertEqual(error as? XCXError, XCXError.futureDate)
        }
        let nextDay = try store.drawTodayCard(request, today: "2026-12-01")
        XCTAssertEqual(nextDay.moodWord, "")
        XCTAssertFalse(nextDay.alreadyDrawn, "跨天必须可以重新抽")
        let stateNextDay = try store.getState(today: "2026-12-01")
        XCTAssertEqual(stateNextDay.todayDraw?.faceIndex, 7)
        XCTAssertEqual(stateNextDay.cards.map(\.faceIndex), [7, 2])
        let stateFirstDay = try store.getState(today: "2026-11-30")
        XCTAssertEqual(stateFirstDay.todayDraw?.faceIndex, 2, "查询某一天应返回那一天自己的记录，与其他日期互不影响")
    }

    // MARK: - Phase 2: v6 migration, dishes, multi-photo, dance photo cleanup, v1/v2 backup compat

    func testMigrationReachesVersion6WithDishesAndPhotoKeysColumns() throws {
        XCTAssertEqual(db.userVersion(), 6)
        for (table, column) in [("shops", "dishes"), ("shops", "photo_keys"), ("dances", "photo_keys")] {
            let stmt = try db.prepare("SELECT type, [notnull], dflt_value FROM pragma_table_info(?) WHERE name = ?;")
            stmt.bind(1, table); stmt.bind(2, column)
            XCTAssertEqual(stmt.step(), SQLITE_ROW, "\(table).\(column)")
            XCTAssertEqual(stmt.columnText(0), "TEXT")
            XCTAssertEqual(stmt.columnInt(1), 1)
            XCTAssertEqual(stmt.columnText(2), "'[]'")
        }
    }

    func testMigratingVersion5PreservesRecordsAndAddsEmptyDishesAndPhotoKeys() throws {
        let old = try Database(path: tmpDir.appendingPathComponent("v5.db").path)
        try old.exec(Migrations.v1); try old.exec(Migrations.v2); try old.exec(Migrations.v3)
        try old.exec(Migrations.v4); try old.exec(Migrations.v5)
        try old.setUserVersion(5)
        try old.exec("""
            INSERT INTO shops (id, name, prov, city, date, created_at) VALUES (7, '老店', '广东', '广州', '2026-11-30', 0);
            INSERT INTO dances (id, date, studio, minutes, created_at) VALUES (9, '2026-11-30', '老舞房', 85, 0);
            """)
        try Migrations.migrate(old)
        try Migrations.migrate(old)
        XCTAssertEqual(old.userVersion(), 6)
        let state = try Store(db: old, blobs: blobs).getState(today: "2026-11-30")
        XCTAssertEqual(state.shops.first?.id, 7)
        XCTAssertEqual(state.shops.first?.dishes, [])
        XCTAssertEqual(state.shops.first?.photoUrls, [])
        XCTAssertEqual(state.dances.first?.id, 9)
        XCTAssertEqual(state.dances.first?.photoUrls, [])
    }

    func testAddAndUpdateShopDishesAreSanitizedTrimmedDedupedAndCapped() throws {
        let add = try store.addShop(AddShopRequest(name: "橙子店", prov: "广东", city: "广州", cat: "other", stars: 4, date: "2026-11-29",
                                                     dishes: [" 牛肉 ", "牛肉", "", "  ", String(repeating: "字", count: 31)]), today: "2026-11-30")
        var state = try store.getState(today: "2026-11-30")
        XCTAssertEqual(state.shops.first { $0.id == add.id }?.dishes, ["牛肉"])

        let manyDishes = (1...15).map { "菜\($0)" }
        _ = try store.updateShop(UpdateShopRequest(id: add.id, name: "橙子店", prov: "广东", city: "广州", cat: "other", stars: 4, date: "2026-11-29", dishes: manyDishes), today: "2026-11-30")
        state = try store.getState(today: "2026-11-30")
        XCTAssertEqual(state.shops.first { $0.id == add.id }?.dishes.count, 12)

        // Omitting dishes on a further update must leave the existing list untouched.
        _ = try store.updateShop(UpdateShopRequest(id: add.id, name: "橙子店", prov: "广东", city: "广州", cat: "other", stars: 5, date: "2026-11-29"), today: "2026-11-30")
        state = try store.getState(today: "2026-11-30")
        XCTAssertEqual(state.shops.first { $0.id == add.id }?.dishes.count, 12, "未传 dishes 应保持原值")
    }

    func testAddShopMultiPhotoCapsAtSixAndFirstBecomesLegacyPhotoUrl() throws {
        let photos = (1...8).map { PhotoUpload(base64: Data("photo-\($0)".utf8).base64EncodedString(), type: "image/png") }
        let add = try store.addShop(AddShopRequest(name: "多图店", prov: "广东", city: "广州", cat: "other", stars: 4, date: "2026-11-29", photos: photos), today: "2026-11-30")
        let shop = try XCTUnwrap(store.getState(today: "2026-11-30").shops.first { $0.id == add.id })
        XCTAssertEqual(shop.photoUrls.count, 6, "应按上限截断为 6 张")
        XCTAssertEqual(shop.photoUrl, shop.photoUrls.first)
    }

    func testUpdateShopKeptPhotoUrlsFiltersForeignUrlsAndDeletesUnkeptBlobs() throws {
        let photos = (1...3).map { PhotoUpload(base64: Data("photo-\($0)".utf8).base64EncodedString(), type: "image/png") }
        let add = try store.addShop(AddShopRequest(name: "保留测试店", prov: "广东", city: "广州", cat: "other", stars: 4, date: "2026-11-29", photos: photos), today: "2026-11-30")
        let before = try XCTUnwrap(store.getState(today: "2026-11-30").shops.first { $0.id == add.id })
        XCTAssertEqual(before.photoUrls.count, 3)
        let keepFirst = [before.photoUrls[0]]
        let unkeptKeys = before.photoUrls.dropFirst().map { String($0.dropFirst("./blobs/".count)) }
        for key in unkeptKeys { XCTAssertTrue(blobs.exists(key)) }

        _ = try store.updateShop(UpdateShopRequest(id: add.id, name: "保留测试店", prov: "广东", city: "广州", cat: "other", stars: 4, date: "2026-11-29",
                                                      keptPhotoUrls: keepFirst + ["./blobs/not-mine-key"],
                                                      newPhotos: [PhotoUpload(base64: Data("photo-new".utf8).base64EncodedString())]), today: "2026-11-30")
        let after = try XCTUnwrap(store.getState(today: "2026-11-30").shops.first { $0.id == add.id })
        XCTAssertEqual(after.photoUrls.count, 2, "伪造的外部 URL 必须被过滤，不计入")
        XCTAssertEqual(after.photoUrls.first, keepFirst.first)
        for key in unkeptKeys { XCTAssertFalse(blobs.exists(key), "未保留的旧图应被删除") }
    }

    func testAddAndUpdateDancePhotosAndDeleteDanceCleansUpBlobs() throws {
        let photos = [PhotoUpload(base64: Data("dance-photo-1".utf8).base64EncodedString(), type: "image/png")]
        let add = try store.addDance(AddDanceRequest(date: "2026-11-29", minutes: 60, photos: photos), today: "2026-11-30")
        var dance = try XCTUnwrap(store.getState(today: "2026-11-30").dances.first { $0.id == add.id })
        XCTAssertEqual(dance.photoUrls.count, 1)
        let firstKey = String(dance.photoUrls[0].dropFirst("./blobs/".count))
        XCTAssertTrue(blobs.exists(firstKey))

        _ = try store.updateDance(UpdateDanceRequest(id: add.id, date: "2026-11-29", minutes: 60,
                                                        keptPhotoUrls: [], newPhotos: [PhotoUpload(base64: Data("dance-photo-2".utf8).base64EncodedString())]), today: "2026-11-30")
        dance = try XCTUnwrap(store.getState(today: "2026-11-30").dances.first { $0.id == add.id })
        XCTAssertEqual(dance.photoUrls.count, 1)
        XCTAssertFalse(blobs.exists(firstKey), "换图后旧图应被清理")
        let secondKey = String(dance.photoUrls[0].dropFirst("./blobs/".count))
        XCTAssertTrue(blobs.exists(secondKey))

        _ = try store.deleteDance(DeleteDanceRequest(id: add.id))
        XCTAssertFalse(blobs.exists(secondKey), "删除练舞记录应清理其全部照片")
    }

    func testRestoreAcceptsLegacyVersion1BackupMissingDishesAndPhotoKeys() throws {
        let legacyShopDict: [String: Any] = [
            "id": 1, "name": "老版本店", "prov": "广东", "city": "广州", "address": "",
            "cat": "other", "stars": 4, "date": "2026-11-29", "note": "",
            "photoKey": NSNull(), "isSeed": false, "createdAt": Int64(0),
        ]
        let legacyDanceDict: [String: Any] = [
            "id": 2, "date": "2026-11-29", "minutes": 45, "studio": "老舞房", "style": "",
            "timeText": "", "note": "", "isSeed": false, "address": "", "city": "", "createdAt": Int64(0),
        ]
        let backupDict: [String: Any] = [
            "shops": [legacyShopDict], "wishlist": [], "cards": [], "dances": [legacyDanceDict],
            "moods": [], "customProvs": [], "todayDraws": [],
        ]
        let manifestDict: [String: Any] = [
            "version": 1, "exportedAtMs": Int64(1_000), "shopCount": 1, "wishCount": 0, "cardCount": 0,
            "danceCount": 1, "moodCount": 0, "customProvCount": 0, "todayDrawCount": 0,
        ]
        let legacyZip = BackupArchive.build([
            BackupArchive.Entry(name: "manifest.json", data: try JSONSerialization.data(withJSONObject: manifestDict)),
            BackupArchive.Entry(name: "backup.json", data: try JSONSerialization.data(withJSONObject: backupDict)),
        ])

        let inspection = try store.inspectBackupZipData(legacyZip)
        XCTAssertEqual(inspection.shopCount, 1)
        XCTAssertEqual(inspection.danceCount, 1)

        let result = try store.restoreBackupZipData(legacyZip, nowMs: 2_000)
        XCTAssertTrue(result.ok)
        let state = try store.getState(today: "2026-11-30")
        XCTAssertEqual(state.shops.first?.dishes, [], "v1 备份缺失 dishes 应兜底为空数组")
        XCTAssertEqual(state.shops.first?.photoUrls, [])
        XCTAssertEqual(state.dances.first?.photoUrls, [])
    }

    func testExportBackupRoundTripsMultiPhotoShopAndDanceThroughV2() throws {
        let shopPhotos = [PhotoUpload(base64: Data("shop-a".utf8).base64EncodedString()), PhotoUpload(base64: Data("shop-b".utf8).base64EncodedString())]
        let shop = try store.addShop(AddShopRequest(name: "多图回滚店", prov: "广东", city: "广州", cat: "other", stars: 4, date: "2026-11-29", dishes: ["牛肉"], photos: shopPhotos), today: "2026-11-30")
        let dancePhotos = [PhotoUpload(base64: Data("dance-a".utf8).base64EncodedString())]
        let dance = try store.addDance(AddDanceRequest(date: "2026-11-29", minutes: 60, photos: dancePhotos), today: "2026-11-30")

        let exported = try store.exportBackupZipData(nowMs: 1_000)
        let entries = try BackupArchive.read(exported)
        let manifestDict = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(entries["manifest.json"])) as? [String: Any])
        XCTAssertEqual(manifestDict["version"] as? Int, 2)

        let inspection = try store.inspectBackupZipData(exported)
        XCTAssertEqual(inspection.blobCount, 3, "店铺 2 张 + 跳舞 1 张去重后应共 3 个 blob")

        // Mutate live DB, then restore, and verify multi-photo data survives the round trip.
        _ = try store.addShop(AddShopRequest(name: "会被清掉的店", prov: "湖南", city: "长沙", cat: "other", stars: 3, date: "2026-11-29"), today: "2026-11-30")
        _ = try store.restoreBackupZipData(exported, nowMs: 2_000)

        let state = try store.getState(today: "2026-11-30")
        let restoredShop = try XCTUnwrap(state.shops.first { $0.id == shop.id })
        XCTAssertEqual(restoredShop.dishes, ["牛肉"])
        XCTAssertEqual(restoredShop.photoUrls.count, 2)
        let restoredDance = try XCTUnwrap(state.dances.first { $0.id == dance.id })
        XCTAssertEqual(restoredDance.photoUrls.count, 1)
    }
}
