import MapKit
import UIKit
import WebKit

/// Bridges the web client's `window.webkit.messageHandlers.xcx.postMessage(...)`
/// calls (expected to use the reply-returning promise API) straight into
/// `ActionDispatcher`, replacing the original `client/src/rpc.ts` HTTP POST.
/// Registered under the fixed handler name `xcx` via
/// `WKUserContentController.addScriptMessageHandler(_:contentWorld:name:)`
/// (the WKScriptMessageHandlerWithReply overload).
final class XCXMessageHandler: NSObject, WKScriptMessageHandlerWithReply {
    private let dispatcher: ActionDispatcher
    @MainActor private var hapticPlayers: [HapticStyle: () -> Void] = [:]
    @MainActor private lazy var places = XCXPlaces()
    @MainActor private lazy var safety = XCXSafety(store: XCXAppEnvironment.shared.store)
    /// The view controller to present share sheets / document pickers /
    /// confirmation alerts on, for `exportBackupZip`/`importBackupZip`.
    /// Weak: XCXWebViewController owns this handler (strongly, via its own
    /// `messageHandler` property), so a strong back-reference here would be
    /// a retain cycle.
    @MainActor weak var presenter: UIViewController?

    init(dispatcher: ActionDispatcher) {
        self.dispatcher = dispatcher
    }

    // @MainActor: every branch below either already runs on the main actor
    // (the @MainActor helper methods) or touches XCXCore's single shared
    // SQLite connection via `dispatcher.handle`. Database is not itself
    // synchronized, so every access -- including the ones from this handler
    // -- must be serialized onto the same actor as XCXSafety to avoid
    // concurrent readers/writers on one sqlite3* handle.
    @MainActor
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) async -> (Any?, String?) {
        if let body = message.body as? [String: Any] {
            switch body["action"] as? String {
            case "openExternalMap": return await openExternalMap(body["args"])
            case "readClipboard": return await readClipboard(body["args"])
            case "searchPlaces": return await searchPlaces(body["args"])
            case "getLocationContext", "requestCurrentPlace":
                return await locationContext(body["args"], askByDefault: body["action"] as? String == "requestCurrentPlace")
            case "completePlaces": return await completePlaces(body["args"])
            case "resolvePlace": return await resolvePlace(body["args"])
            case "haptic": return haptic(body["args"], in: message.webView)
            case "getSafetyStatus": return await getSafetyStatus()
            case "setSafetyReminders": return await setSafetyReminders(body["args"])
            case "exportBackupZip": return await exportBackupZip()
            case "importBackupZip": return await importBackupZip()
            default: break
            }
        }
        guard JSONSerialization.isValidJSONObject(message.body),
              let requestData = try? JSONSerialization.data(withJSONObject: message.body) else {
            return (nil, "无效消息格式：期望 { action, args }")
        }
        let resultData = dispatcher.handle(requestData, today: XCXDateProvider.todayIso())
        guard let resultObj = try? JSONSerialization.jsonObject(with: resultData) else {
            return (nil, "内部响应序列化失败")
        }
        return (resultObj, nil)
    }

    private enum HapticStyle: String {
        case selection, light, medium, success, warning
    }

    @MainActor
    private func haptic(_ args: Any?, in view: WKWebView?) -> (Any?, String?) {
        guard let args = args as? [String: Any], let name = args["style"] as? String,
              let style = HapticStyle(rawValue: name) else {
            return (nil, "触感类型无效")
        }
        #if !targetEnvironment(simulator)
        if let view {
            let play = hapticPlayers[style] ?? makeHapticPlayer(style, in: view)
            hapticPlayers[style] = play
            play()
        }
        #endif
        return (["data": ["ok": true]], nil)
    }

    @MainActor
    private func makeHapticPlayer(_ style: HapticStyle, in view: UIView) -> () -> Void {
        switch style {
        case .selection:
            let feedback: UISelectionFeedbackGenerator
            if #available(iOS 26.0, *) {
                feedback = UISelectionFeedbackGenerator(view: view)
            } else {
                feedback = UISelectionFeedbackGenerator()
            }
            return {
                feedback.prepare()
                feedback.selectionChanged()
            }
        case .light, .medium:
            let impact: UIImpactFeedbackGenerator.FeedbackStyle = style == .light ? .light : .medium
            let feedback: UIImpactFeedbackGenerator
            if #available(iOS 26.0, *) {
                feedback = UIImpactFeedbackGenerator(style: impact, view: view)
            } else {
                feedback = UIImpactFeedbackGenerator(style: impact)
            }
            return {
                feedback.prepare()
                feedback.impactOccurred()
            }
        case .success, .warning:
            let feedback: UINotificationFeedbackGenerator
            if #available(iOS 26.0, *) {
                feedback = UINotificationFeedbackGenerator(view: view)
            } else {
                feedback = UINotificationFeedbackGenerator()
            }
            return {
                feedback.prepare()
                feedback.notificationOccurred(style == .success ? .success : .warning)
            }
        }
    }

    @MainActor
    private func getSafetyStatus() async -> (Any?, String?) {
        do {
            return placeReply(try await safety.getSafetyStatus())
        } catch {
            return (nil, error.localizedDescription)
        }
    }

    @MainActor
    private func setSafetyReminders(_ args: Any?) async -> (Any?, String?) {
        let args = args as? [String: Any] ?? [:]
        do {
            let status = try await safety.setSafetyReminders(
                signReminderOn: args["signReminderOn"] as? Bool,
                backupReminderOn: args["backupReminderOn"] as? Bool
            )
            return placeReply(status)
        } catch {
            return (nil, error.localizedDescription)
        }
    }

    @MainActor
    private func exportBackupZip() async -> (Any?, String?) {
        guard let presenter else { return (nil, "无法展示分享面板") }
        do {
            return ((["data": try await safety.exportBackupZip(from: presenter)]) as [String: Any], nil)
        } catch {
            return (nil, error.localizedDescription)
        }
    }

    @MainActor
    private func importBackupZip() async -> (Any?, String?) {
        guard let presenter else { return (nil, "无法展示文件选择器") }
        do {
            return ((["data": try await safety.importBackupZip(from: presenter)]) as [String: Any], nil)
        } catch {
            return (nil, error.localizedDescription)
        }
    }

    private struct ClipboardReply: Encodable {
        let text: String
        let place: PlaceResult?
    }

    @MainActor
    private func readClipboard(_ args: Any?) async -> (Any?, String?) {
        let request = args as? [String: Any]
        let text = UIPasteboard.general.string ?? ""
        let place = PlaceLookup.parseShare(text, knownCities: request?["knownCities"] as? [String] ?? [],
                                           fallbackCity: request?["city"] as? String ?? "")
        return placeReply(ClipboardReply(text: text, place: place))
    }

    @MainActor
    private func searchPlaces(_ args: Any?) async -> (Any?, String?) {
        guard let args = args as? [String: Any],
              let query = (args["query"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !query.isEmpty else { return (nil, "先写个要找的地点呀") }
        do {
            return try await placeReply(places.searchPlaces(query: query, city: city(in: args), knownCities: args["knownCities"] as? [String] ?? []))
        } catch let error as MKError where error.code == .placemarkNotFound {
            return placeReply([PlaceResult]())
        } catch {
            return (nil, "地图暂时没搜到，请稍后再试。")
        }
    }

    @MainActor
    private func locationContext(_ args: Any?, askByDefault: Bool) async -> (Any?, String?) {
        let args = args as? [String: Any] ?? [:]
        let kind = args["kind"] as? String
        return await placeReply(places.locationContext(askPermission: args["requestPermission"] as? Bool ?? askByDefault,
                                                        kind: ["shop", "dance"].contains(kind) ? kind : nil,
                                                        knownCities: args["knownCities"] as? [String] ?? []))
    }

    @MainActor
    private func completePlaces(_ args: Any?) async -> (Any?, String?) {
        guard let args = args as? [String: Any],
              let query = (args["query"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              query.count >= 2 else { return placeReply([XCXPlaces.Suggestion]()) }
        return await placeReply(places.complete(query: query, city: city(in: args), coordinate: coordinate(in: args)))
    }

    @MainActor
    private func resolvePlace(_ args: Any?) async -> (Any?, String?) {
        let args = args as? [String: Any] ?? [:]
        return await placeReply(places.resolve(id: args["completionId"] as? String, title: args["title"] as? String ?? "",
                                               subtitle: args["subtitle"] as? String ?? "", city: city(in: args),
                                               coordinate: coordinate(in: args), knownCities: args["knownCities"] as? [String] ?? []))
    }

    private func city(in args: [String: Any]) -> String {
        PlaceLookup.normalizeCity(args["city"] as? String ?? "")
    }

    private func coordinate(in args: [String: Any]) -> CLLocationCoordinate2D? {
        guard let lat = args["lat"] as? Double, let lng = args["lng"] as? Double else { return nil }
        let coordinate = CLLocationCoordinate2D(latitude: lat, longitude: lng)
        return CLLocationCoordinate2DIsValid(coordinate) ? coordinate : nil
    }

    private func placeReply(_ value: some Encodable) -> (Any?, String?) {
        guard let data = try? JSONEncoder().encode(value),
              let result = try? JSONSerialization.jsonObject(with: data, options: .fragmentsAllowed) else {
            return (nil, "地点资料读取失败")
        }
        return (["data": result], nil)
    }

    @MainActor
    private func openExternalMap(_ args: Any?) async -> (Any?, String?) {
        guard let args = args as? [String: Any],
              let data = try? JSONSerialization.data(withJSONObject: args),
              let request = try? JSONDecoder().decode(OpenExternalMapRequest.self, from: data) else {
            return (nil, "地图参数无效")
        }
        do {
            let urls = try request.urls()
            let application = UIApplication.shared
            let available = application.canOpenURL(urls.target)
            if available, await application.open(urls.target, options: [:]) {
                return (["data": ["opened": true]], nil)
            }
            var result: [String: Any] = ["opened": false]
            result["message"] = available || request.app == .apple
                ? "无法打开\(request.app.name)"
                : "未安装\(request.app.name)"
            if request.app != .apple { result["fallbackUrl"] = urls.apple.absoluteString }
            return (["data": result], nil)
        } catch {
            return (nil, error.localizedDescription)
        }
    }
}
