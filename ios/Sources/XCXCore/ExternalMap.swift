import Foundation

struct OpenExternalMapRequest: Decodable {
    enum App: String, Decodable {
        case apple
        case amap
        case dianping

        var name: String {
            switch self {
            case .apple: "苹果地图"
            case .amap: "高德地图"
            case .dianping: "大众点评"
            }
        }
    }

    let app: App
    let query: String
    let city: String?
    let address: String?

    func urls() throws -> (target: URL, apple: URL) {
        let query = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let city = city?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !query.isEmpty || !city.isEmpty else {
            throw XCXError.invalidArgs("先填写地点")
        }

        var seen = Set<String>()
        let terms = [city, address?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "", query]
            .filter { !$0.isEmpty && seen.insert($0).inserted }
            .joined(separator: " ")
        let unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        guard let encoded = terms.addingPercentEncoding(withAllowedCharacters: unreserved),
              let apple = URL(string: "maps://?q=\(encoded)") else {
            throw XCXError.invalidArgs("无法编码地点")
        }
        let target: URL?
        switch app {
        case .apple:
            target = apple
        case .amap:
            target = URL(string: "iosamap://poi?sourceApplication=xiaochengxu&name=\(encoded)&dev=0")
        case .dianping:
            target = URL(string: "dianping://search?keyword=\(encoded)")
        }
        guard let target else { throw XCXError.invalidArgs("无法生成地图链接") }
        return (target, apple)
    }
}
