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

    init(dispatcher: ActionDispatcher) {
        self.dispatcher = dispatcher
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) async -> (Any?, String?) {
        if let body = message.body as? [String: Any] {
            switch body["action"] as? String {
            case "openExternalMap": return await openExternalMap(body["args"])
            case "readClipboard": return await readClipboard(body["args"])
            case "searchPlaces": return await searchPlaces(body["args"])
            case "haptic": return haptic(body["args"], in: message.webView)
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
        let city = PlaceLookup.normalizeCity(args["city"] as? String ?? "")
        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = city.isEmpty || query.contains(city) ? query : "\(city) \(query)"
        request.resultTypes = [.pointOfInterest, .address]
        let knownCities = args["knownCities"] as? [String] ?? []
        do {
            let response = try await MKLocalSearch(request: request).start()
            var places: [PlaceResult] = []
            for item in response.mapItems {
                guard let name = item.name else { continue }
                let fullAddress: String
                let locality: String
                if #available(iOS 26.0, *) {
                    let representations = item.addressRepresentations
                    guard let address = representations?.fullAddress(includingRegion: false, singleLine: true)
                            ?? item.address?.fullAddress else { continue }
                    fullAddress = address
                    locality = representations?.cityName ?? ""
                } else {
                    let placemark = item.placemark
                    locality = placemark.locality ?? placemark.administrativeArea ?? ""
                    var seen = Set([locality, placemark.administrativeArea ?? ""])
                    fullAddress = [placemark.subAdministrativeArea, placemark.subLocality,
                                   placemark.thoroughfare, placemark.subThoroughfare]
                        .compactMap { $0 }
                        .filter { seen.insert($0).inserted }
                        .joined(separator: placemark.isoCountryCode == "CN" ? "" : " ")
                }
                let result = PlaceLookup.fromAddress(name: name, fullAddress: fullAddress,
                                                     cityHint: locality, knownCities: knownCities)
                guard !result.address.isEmpty, !places.contains(result) else { continue }
                places.append(result)
                if places.count == 8 { break }
            }
            return placeReply(places)
        } catch let error as MKError where error.code == .placemarkNotFound {
            return placeReply([PlaceResult]())
        } catch {
            return (nil, "地图暂时没搜到，请稍后再试。")
        }
    }

    private func placeReply(_ value: some Encodable) -> (Any?, String?) {
        guard let data = try? JSONEncoder().encode(value),
              let result = try? JSONSerialization.jsonObject(with: data) else {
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
