import Foundation

/// Routes a decoded `{ "action": string, "args": object }` message (as delivered by
/// WKScriptMessageHandlerWithReply) to the matching Store method, and serializes the
/// result back into `{ "data": ... }` or `{ "error": "..." }` -- the exact envelope
/// shape the original `client/src/rpc.ts` / `defineAction.ts` used over HTTP, now
/// produced in-process with no server.
///
/// The app supplies the device's local date once per call so tests can pin it.
public final class ActionDispatcher {
    private let store: Store

    public init(store: Store) {
        self.store = store
    }

    private struct Envelope: Decodable {
        let action: String
        let args: [String: JSONValue]?
    }

    public func handle(_ requestData: Data, today: String) -> Data {
        do {
            let env = try JSONDecoder().decode(Envelope.self, from: requestData)
            let argsData = try JSONValue.object(env.args ?? [:]).encodedData()
            let data: Encodable = try run(action: env.action, argsData: argsData, today: today)
            return try wrap(data: data)
        } catch let err as XCXError {
            return wrapError(err.localizedDescription)
        } catch {
            return wrapError("\(error)")
        }
    }

    private func run(action: String, argsData: Data, today: String) throws -> Encodable {
        let dec = JSONDecoder()
        switch action {
        case "getState":
            return try store.getState(today: today)
        case "importSeed":
            return try store.importSeed()
        case "addShop":
            return try store.addShop(dec.decode(AddShopRequest.self, from: argsData), today: today)
        case "updateShop":
            return try store.updateShop(dec.decode(UpdateShopRequest.self, from: argsData), today: today)
        case "deleteShop":
            return try store.deleteShop(dec.decode(DeleteShopRequest.self, from: argsData))
        case "addWish":
            return try store.addWish(dec.decode(AddWishRequest.self, from: argsData))
        case "deleteWish":
            return try store.deleteWish(dec.decode(DeleteWishRequest.self, from: argsData))
        case "updateWish":
            return try store.updateWish(dec.decode(UpdateWishRequest.self, from: argsData))
        case "collectCard":
            return try store.collectCard(dec.decode(CollectCardRequest.self, from: argsData))
        case "deleteCard":
            return try store.deleteCard(dec.decode(DeleteCardRequest.self, from: argsData))
        case "addDance":
            return try store.addDance(dec.decode(AddDanceRequest.self, from: argsData), today: today)
        case "deleteDance":
            return try store.deleteDance(dec.decode(DeleteDanceRequest.self, from: argsData))
        case "updateDance":
            return try store.updateDance(dec.decode(UpdateDanceRequest.self, from: argsData), today: today)
        case "addMood":
            return try store.addMood(dec.decode(AddMoodRequest.self, from: argsData), today: today)
        case "deleteMood":
            return try store.deleteMood(dec.decode(DeleteMoodRequest.self, from: argsData))
        case "updateMood":
            return try store.updateMood(dec.decode(UpdateMoodRequest.self, from: argsData), today: today)
        case "addCustomProv":
            return try store.addCustomProv(dec.decode(AddCustomProvRequest.self, from: argsData))
        case "drawTodayCard":
            return try store.drawTodayCard(dec.decode(DrawTodayCardRequest.self, from: argsData), today: today)
        default:
            throw XCXError.invalidArgs("未知 action: \(action)")
        }
    }

    private func wrap(data: Encodable) throws -> Data {
        let inner = try JSONEncoder().encode(AnyEncodableBox(data))
        let obj = try JSONSerialization.jsonObject(with: inner)
        let envelope: [String: Any] = ["data": obj]
        return try JSONSerialization.data(withJSONObject: envelope)
    }

    private func wrapError(_ message: String) -> Data {
        let envelope = ["error": message]
        return (try? JSONSerialization.data(withJSONObject: envelope)) ?? Data("{\"error\":\"unknown\"}".utf8)
    }
}

/// Type-erasing box so `run(...)` can return heterogeneous Encodable response
/// structs through one function signature.
private struct AnyEncodableBox: Encodable {
    let value: Encodable
    init(_ value: Encodable) { self.value = value }
    func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
}

/// Minimal JSON value tree used only to carry `args` through as opaque JSON
/// until the per-action Decodable type is known (avoids pulling in a third-party
/// JSON library).
public indirect enum JSONValue: Decodable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null; return }
        if let b = try? c.decode(Bool.self) { self = .bool(b); return }
        if let n = try? c.decode(Double.self) { self = .number(n); return }
        if let s = try? c.decode(String.self) { self = .string(s); return }
        if let a = try? c.decode([JSONValue].self) { self = .array(a); return }
        if let o = try? c.decode([String: JSONValue].self) { self = .object(o); return }
        throw DecodingError.dataCorruptedError(in: c, debugDescription: "无法解析 JSON 值")
    }

    func encodedData() throws -> Data {
        try JSONSerialization.data(withJSONObject: toFoundation())
    }

    private func toFoundation() -> Any {
        switch self {
        case .null: return NSNull()
        case .bool(let b): return b
        case .number(let n): return n
        case .string(let s): return s
        case .array(let a): return a.map { $0.toFoundation() }
        case .object(let o): return o.mapValues { $0.toFoundation() }
        }
    }
}
