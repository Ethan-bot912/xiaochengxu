import Foundation

struct PlaceResult: Codable, Equatable {
    let name: String
    let city: String
    let district: String
    let address: String
    let subtitle: String
}

enum PlaceLookup {
    private static func trim(_ value: String) -> String {
        value.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func normalizeCity(_ value: String) -> String {
        let name = trim(value).replacing(/^臺/, with: "台")
        if name == "海南藏族自治州" { return "海南州" }
        if name == "神农架林区" { return "神农架" }
        let city = name
            .replacing(/(?:土家族|傈僳族|景颇族|哈尼族|朝鲜族|布依族|柯尔克孜|哈萨克|蒙古|回族|藏族|羌族|苗族|侗族|白族|彝族|傣族|壮族)+自治州$/, with: "")
            .replacing(/(?:自治州|地区|市|盟)$/, with: "")
        if city.contains(/(?:区|县|旗|街道|镇|乡|路|号)$/), !["景德镇", "萍乡", "新乡"].contains(city) { return "" }
        return switch city {
        case "兴安": "兴安盟"
        case "锡林郭勒": "锡林郭勒盟"
        case "阿拉善": "阿拉善盟"
        case "博尔塔拉": "博州"
        case "巴音郭楞": "巴州"
        case "克孜勒苏": "克州"
        default: city
        }
    }

    static func fromAddress(name: String, fullAddress: String, cityHint: String = "", knownCities: [String]) -> PlaceResult {
        let separator = /^[\s,，、·:：-]+/
        var text = trim(fullAddress)
            .replacing(/^中国(?:大陆)?[\s,，·]*/, with: "")
            .replacing(/^(?:内蒙古自治区|广西壮族自治区|西藏自治区|宁夏回族自治区|新疆维吾尔自治区)/, with: "")
            .replacing(/^\p{Han}{2,3}省/, with: "")
            .replacing(separator, with: "")
        let cityPrefix = /^(?:神农架林区|(?:(?![区县旗])\p{Han}){2,22}?(?:自治州|地区|市|盟)(?!区))/
        let withoutShortProvince = text.replacing(/^(?:河北|山西|内蒙古|辽宁|吉林|黑龙江|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|广西|海南|四川|贵州|云南|西藏|陕西|甘肃|青海|宁夏|新疆)[\s,，·]*/, with: "")
        if withoutShortProvince != text,
           withoutShortProvince.contains(cityPrefix) || knownCities.contains(where: { withoutShortProvince.hasPrefix($0) }) {
            text = withoutShortProvince
        }
        let explicit = text.firstMatch(of: /^(?:北京|上海|天津|重庆)市?/).map { String($0.0) }
            ?? text.firstMatch(of: cityPrefix).map { String($0.0) }
        let prefix = explicit ?? knownCities.first { text.hasPrefix($0) }
        let city = normalizeCity(prefix ?? cityHint)
        var address = prefix.map { String(text.dropFirst($0.count)) } ?? text
        address = trim(address.replacing(separator, with: ""))
        if !city.isEmpty && address.lowercased().hasSuffix(", \(city.lowercased())") {
            address = String(address.dropLast(city.count + 2))
        }
        let district = address.firstMatch(of: /^\p{Han}{1,12}?(?:自治县|新区|林区|矿区|特区|区|县|旗|市)/)
            .map { String($0.0) } ?? ""
        return PlaceResult(name: name, city: city, district: district, address: address,
                           subtitle: [city, address].filter { !$0.isEmpty }.joined(separator: " · "))
    }

    static func bestMatch(title: String, subtitle: String, city: String, candidates: [PlaceResult],
                          knownCities: [String]) -> PlaceResult? {
        func key(_ value: String) -> String {
            value.folding(options: [.caseInsensitive, .widthInsensitive], locale: nil)
                .replacing(/[\s\p{P}]+/, with: " ")
                .replacingOccurrences(of: "(?<!\\p{Nd}) | (?!\\p{Nd})", with: "", options: .regularExpression)
        }

        let clue = fromAddress(name: title, fullAddress: subtitle, knownCities: knownCities)
        let nameKey = key(title)
        let cityKey = key(clue.city.isEmpty ? normalizeCity(city) : clue.city)
        let specificAddress = key(String(clue.address.dropFirst(clue.district.count)))
        let locationDetail = /\p{Nd}+(?:号|栋|幢|座|楼|层|室|单元|铺)|大道|街(?!道)|[路巷弄]|大厦|广场|商场|购物中心|写字楼|酒店|大学|\p{Han}{2,}城/
        guard !nameKey.isEmpty, specificAddress.contains(locationDetail) else { return nil }

        let addressKey = key(clue.address)
        // Digits inside the literal already have matching neighbors. Guard either edge
        // when it starts or ends with a digit so a number cannot match only in part.
        let before = addressKey.contains(/^\p{Nd}/) ? "(?<!\\p{Nd})" : ""
        let after = addressKey.contains(/\p{Nd}$/) ? "(?!\\p{Nd})" : ""
        let addressPattern = before + NSRegularExpression.escapedPattern(for: addressKey) + after

        let matches = candidates.filter {
            key($0.name) == nameKey && !$0.address.isEmpty &&
                (cityKey.isEmpty || key(normalizeCity($0.city)) == cityKey) &&
                key($0.address).range(of: addressPattern, options: .regularExpression) != nil
        }
        return matches.count == 1 ? matches.first : nil
    }

    static func parseShare(_ raw: String, knownCities: [String], fallbackCity: String = "") -> PlaceResult? {
        let nameLabel = /^(?:店名|名称|商户|商家|店铺|地点|舞房|(?i:POI))\s*[:：]\s*/
        let addressLabel = /^(?:详细)?(?:地址|位置)\s*[:：]\s*/
        let cityLabel = /^城市\s*[:：]\s*/
        let shareCue = /打开|查看|复制|分享|点击|快来|一起去|推荐|高德地图|大众点评/
        let addressCue = /省|市|区|县|街道|路|街|巷|号|大厦|广场|商场|楼|乡|镇/
        let clean = raw.replacing(/(?i:https?):\/\/[^\s<>《》【】「」]+/, with: "")
        let lines = clean.replacing(/([^\n])\s*((?:详细)?(?:地址|位置|城市)\s*[:：])/) { "\($0.1)\n\($0.2)" }
            .split(whereSeparator: \.isNewline).map { trim(String($0)) }.filter { !$0.isEmpty }
        let quoted = clean.firstMatch(of: /[【「『“]([^】」』”\n]+)[】」』”]/).map { String($0.1) }
        let labeledName = lines.first { $0.contains(nameLabel) }?.replacing(nameLabel, with: "")
        let nameLine = lines.first { !$0.contains(addressLabel) && !$0.contains(cityLabel) && !$0.contains(shareCue) }
        let name = trim((labeledName ?? quoted.flatMap { $0.contains(shareCue) ? nil : $0 } ?? nameLine ?? "")
            .replacing(/^[\s【「『“《]+|[\s】」』”》]+$/, with: ""))
        let labeledCity = lines.first { $0.contains(cityLabel) }?.replacing(cityLabel, with: "")
        let fullAddress = lines.first { $0.contains(addressLabel) }?.replacing(addressLabel, with: "")
            ?? lines.first { $0 != nameLine && !$0.contains(nameLabel) && !$0.contains(cityLabel)
                && !$0.contains(shareCue) && $0.contains(addressCue) }
        guard !name.isEmpty, let fullAddress, name != fullAddress else { return nil }
        let place = fromAddress(name: name, fullAddress: fullAddress, cityHint: labeledCity ?? fallbackCity, knownCities: knownCities)
        return place.address.isEmpty ? nil : place
    }
}
