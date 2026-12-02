import Foundation

// Codable request/response models for every action. Field names and
// semantics are ported 1:1 from `server/src/actions.ts` in the standalone
// snapshot, except where this task's alignment note explicitly changes the
// contract (addShop/updateShop photo fields, drawTodayCard, getState.todayDraw).

public struct ShopOut: Codable, Equatable {
    public let id: Int
    public let name: String
    public let prov: String
    public let city: String
    public let address: String
    public let cat: String
    public let stars: Int
    public let date: String
    public let note: String
    public let photoUrl: String?
    public let isSeed: Bool
    public let dishes: [String]
    public let photoUrls: [String]

    public func encode(to encoder: Encoder) throws {
        var values = encoder.container(keyedBy: CodingKeys.self)
        try values.encode(id, forKey: .id)
        try values.encode(name, forKey: .name)
        try values.encode(prov, forKey: .prov)
        try values.encode(city, forKey: .city)
        try values.encode(address, forKey: .address)
        try values.encode(cat, forKey: .cat)
        try values.encode(stars, forKey: .stars)
        try values.encode(date, forKey: .date)
        try values.encode(note, forKey: .note)
        try values.encode(photoUrl, forKey: .photoUrl)
        try values.encode(isSeed, forKey: .isSeed)
        try values.encode(dishes, forKey: .dishes)
        try values.encode(photoUrls, forKey: .photoUrls)
    }
}

public struct WishOut: Codable, Equatable {
    public let id: Int
    public let name: String
    public let city: String
    public let prov: String
    public let note: String
    public let isSeed: Bool
    public let address: String
}

public struct CardOut: Codable, Equatable {
    public let id: Int
    public let faceIndex: Int
    public let name: String
    public let iso: String
    public let tags: [String]
    public let moodWord: String
    public let isSeed: Bool
}

public struct DanceOut: Codable, Equatable {
    public let id: Int
    public let date: String
    public let minutes: Int
    public let studio: String
    public let style: String
    public let timeText: String
    public let note: String
    public let isSeed: Bool
    public let address: String
    public let city: String
    public let photoUrls: [String]
}

/// A photo supplied by the client for a new upload -- `base64` is raw (not
/// data-URI prefixed) image bytes, `type` is its MIME type (defaults to
/// `image/jpeg` when omitted, matching the legacy single-photo fields).
public struct PhotoUpload: Codable, Equatable {
    public let base64: String
    public let type: String?
    public init(base64: String, type: String? = nil) { self.base64 = base64; self.type = type }
}

/// `createdAt` is new on the iOS port's wire shape vs. the original moodOut
/// (which omitted it) -- added per this task's explicit requirement so the
/// client can show exact save time for same-day entries.
public struct MoodOut: Codable, Equatable {
    public let id: Int
    public let date: String
    public let word: String
    public let note: String
    public let createdAt: Int64
}

public struct ProvOut: Codable, Equatable {
    public let key: String
    public let short: String
    public let full: String
}

public struct TodayDrawOut: Codable, Equatable {
    public let date: String
    public let faceIndex: Int
    public let name: String
    public let moodWord: String
}

public struct StateResponse: Codable, Equatable {
    public let seeded: Bool
    public let shops: [ShopOut]
    public let wishlist: [WishOut]
    public let cards: [CardOut]
    public let dances: [DanceOut]
    public let moods: [MoodOut]
    public let customProvs: [ProvOut]
    public let todayDraw: TodayDrawOut?

    public func encode(to encoder: Encoder) throws {
        var values = encoder.container(keyedBy: CodingKeys.self)
        try values.encode(seeded, forKey: .seeded)
        try values.encode(shops, forKey: .shops)
        try values.encode(wishlist, forKey: .wishlist)
        try values.encode(cards, forKey: .cards)
        try values.encode(dances, forKey: .dances)
        try values.encode(moods, forKey: .moods)
        try values.encode(customProvs, forKey: .customProvs)
        try values.encode(todayDraw, forKey: .todayDraw)
    }
}

public struct OkResponse: Codable, Equatable { public let ok: Bool }

public struct ImportSeedResponse: Codable, Equatable { public let ok: Bool; public let already: Bool }

public struct AddShopRequest: Codable {
    public let name: String
    public let prov: String
    public let city: String
    public let cat: String
    public let stars: Int
    public let date: String
    public let note: String?
    public let photoBase64: String?
    public let photoType: String?
    public let wishId: Int?
    public let address: String?
    public let dishes: [String]?
    public let photos: [PhotoUpload]?
    public init(name: String, prov: String, city: String, cat: String, stars: Int, date: String, note: String? = nil, photoBase64: String? = nil, photoType: String? = nil, wishId: Int? = nil, address: String? = nil, dishes: [String]? = nil, photos: [PhotoUpload]? = nil) {
        self.name = name; self.prov = prov; self.city = city; self.cat = cat; self.stars = stars
        self.date = date; self.note = note; self.photoBase64 = photoBase64; self.photoType = photoType; self.wishId = wishId
        self.address = address; self.dishes = dishes; self.photos = photos
    }
}
public struct AddShopResponse: Codable, Equatable {
    public let id: Int
    public let milestone: String?

    public func encode(to encoder: Encoder) throws {
        var values = encoder.container(keyedBy: CodingKeys.self)
        try values.encode(id, forKey: .id)
        try values.encode(milestone, forKey: .milestone)
    }
}

public struct DeleteShopRequest: Codable { public let id: Int; public init(id: Int) { self.id = id } }

/// Per the field-alignment note: photoBase64/photoType stay optional (as in
/// addShop); `removePhoto` is new and lets a caller explicitly clear the
/// photo without supplying a replacement. Response is always `{ok:true}`.
public struct UpdateShopRequest: Codable {
    public let id: Int
    public let name: String
    public let prov: String
    public let city: String
    public let cat: String
    public let stars: Int
    public let date: String
    public let note: String?
    public let photoBase64: String?
    public let photoType: String?
    public let removePhoto: Bool?
    public let address: String?
    public let dishes: [String]?
    public let keptPhotoUrls: [String]?
    public let newPhotos: [PhotoUpload]?
    public init(id: Int, name: String, prov: String, city: String, cat: String, stars: Int, date: String, note: String? = nil, photoBase64: String? = nil, photoType: String? = nil, removePhoto: Bool? = nil, address: String? = nil, dishes: [String]? = nil, keptPhotoUrls: [String]? = nil, newPhotos: [PhotoUpload]? = nil) {
        self.id = id; self.name = name; self.prov = prov; self.city = city; self.cat = cat; self.stars = stars
        self.date = date; self.note = note; self.photoBase64 = photoBase64; self.photoType = photoType; self.removePhoto = removePhoto
        self.address = address; self.dishes = dishes; self.keptPhotoUrls = keptPhotoUrls; self.newPhotos = newPhotos
    }
}

public struct AddWishRequest: Codable {
    public let name: String
    public let city: String?
    public let prov: String?
    public let note: String?
    public let address: String?
    public init(name: String, city: String? = nil, prov: String? = nil, note: String? = nil, address: String? = nil) {
        self.name = name; self.city = city; self.prov = prov; self.note = note
        self.address = address
    }
}
public struct AddWishResponse: Codable, Equatable { public let id: Int }

public struct DeleteWishRequest: Codable { public let id: Int; public init(id: Int) { self.id = id } }

public struct UpdateWishRequest: Codable {
    public let id: Int
    public let name: String
    public let city: String?
    public let prov: String?
    public let address: String?
    public let note: String?
    public init(id: Int, name: String, city: String? = nil, prov: String? = nil, address: String? = nil, note: String? = nil) {
        self.id = id; self.name = name; self.city = city; self.prov = prov; self.address = address; self.note = note
    }
}

public struct CollectCardRequest: Codable {
    public let faceIndex: Int
    public let name: String
    public let iso: String
    public let tags: [String]
    public let moodWord: String?
    public init(faceIndex: Int, name: String, iso: String, tags: [String], moodWord: String? = nil) {
        self.faceIndex = faceIndex; self.name = name; self.iso = iso; self.tags = tags; self.moodWord = moodWord
    }
}
public struct CollectCardResponse: Codable, Equatable { public let id: Int }

public struct DeleteCardRequest: Codable { public let id: Int; public init(id: Int) { self.id = id } }

public struct AddDanceRequest: Codable {
    public let date: String
    public let minutes: Int
    public let studio: String?
    public let style: String?
    public let timeText: String?
    public let note: String?
    public let address: String?
    public let city: String?
    public let photos: [PhotoUpload]?
    public init(date: String, minutes: Int, studio: String? = nil, style: String? = nil, timeText: String? = nil, note: String? = nil, address: String? = nil, city: String? = nil, photos: [PhotoUpload]? = nil) {
        self.date = date; self.minutes = minutes; self.studio = studio; self.style = style; self.timeText = timeText; self.note = note
        self.address = address
        self.city = city
        self.photos = photos
    }
}
public struct AddDanceResponse: Codable, Equatable { public let id: Int }

public struct DeleteDanceRequest: Codable { public let id: Int; public init(id: Int) { self.id = id } }

public struct UpdateDanceRequest: Codable {
    public let id: Int
    public let date: String
    public let minutes: Int
    public let studio: String?
    public let city: String?
    public let address: String?
    public let style: String?
    public let timeText: String?
    public let note: String?
    public let keptPhotoUrls: [String]?
    public let newPhotos: [PhotoUpload]?
    public init(id: Int, date: String, minutes: Int, studio: String? = nil, city: String? = nil, address: String? = nil, style: String? = nil, timeText: String? = nil, note: String? = nil, keptPhotoUrls: [String]? = nil, newPhotos: [PhotoUpload]? = nil) {
        self.id = id; self.date = date; self.minutes = minutes; self.studio = studio; self.city = city
        self.address = address; self.style = style; self.timeText = timeText; self.note = note
        self.keptPhotoUrls = keptPhotoUrls; self.newPhotos = newPhotos
    }
}

public struct AddMoodRequest: Codable {
    public let date: String
    public let word: String
    public let note: String?
    public init(date: String, word: String, note: String? = nil) { self.date = date; self.word = word; self.note = note }
}
public struct AddMoodResponse: Codable, Equatable {
    public let id: Int
    public let createdAt: Int64
}

public struct DeleteMoodRequest: Codable { public let id: Int; public init(id: Int) { self.id = id } }

public struct UpdateMoodRequest: Codable {
    public let id: Int
    public let date: String
    public let word: String
    public let note: String?
    public init(id: Int, date: String, word: String, note: String? = nil) {
        self.id = id; self.date = date; self.word = word; self.note = note
    }
}

public struct AddCustomProvRequest: Codable {
    public let key: String
    public let short: String
    public let full: String
    public init(key: String, short: String, full: String) { self.key = key; self.short = short; self.full = full }
}

/// Exact contract from this task's field-alignment note: args carry the
/// caller's local-natural-day `date` plus the card drawn for it; response
/// echoes whichever record now exists for that day (freshly written, or the
/// one already on file) and says which case it was via `alreadyDrawn`.
public struct DrawTodayCardRequest: Codable {
    public let date: String
    public let faceIndex: Int
    public let name: String
    public let moodWord: String?
    public init(date: String, faceIndex: Int, name: String, moodWord: String? = nil) {
        self.date = date; self.faceIndex = faceIndex; self.name = name; self.moodWord = moodWord
    }
}
public struct DrawTodayCardResponse: Codable, Equatable {
    public let date: String
    public let faceIndex: Int
    public let name: String
    public let moodWord: String
    public let alreadyDrawn: Bool
}

// MARK: - Backup

/// Everything restore needs to know about a backup archive before actually
/// touching the database -- returned by `Store.inspectBackupData` and shown
/// to the user for confirmation before `restoreBackupData` runs.
public struct BackupInspection: Codable, Equatable {
    public let shopCount: Int
    public let wishCount: Int
    public let cardCount: Int
    public let danceCount: Int
    public let moodCount: Int
    public let customProvCount: Int
    public let todayDrawCount: Int
    public let blobCount: Int
    public let totalBytes: Int64
    public let exportedAtMs: Int64

    public var totalRecords: Int {
        shopCount + wishCount + cardCount + danceCount + moodCount + customProvCount + todayDrawCount
    }
}

public struct RestoreResult: Codable, Equatable {
    public let ok: Bool
    public let totalRecords: Int
}

public struct BackupMetaStats: Codable, Equatable {
    public let totalRecords: Int
    public let totalBlobBytes: Int64
    public let lastBackupAtMs: Int64?
    public let lastBackupRecords: Int
    public let lastBackupBytes: Int64
}
