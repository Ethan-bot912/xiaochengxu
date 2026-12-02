import XCTest
@testable import XCXCore

final class PlaceLookupTests: XCTestCase {
    private let cities = ["深圳", "杭州", "成都", "上海", "吉林"]

    func testAmapShareExtractsCityAndKeepsDistrictAndStreet() throws {
        let text = "【海岸茶铺（海岸城店）】\n地址：广东省深圳市南山区文心五路33号\n打开高德地图 https://surl.amap.com/example"
        let result = try XCTUnwrap(PlaceLookup.parseShare(text, knownCities: cities))
        XCTAssertEqual(result, PlaceResult(name: "海岸茶铺（海岸城店）", city: "深圳", district: "南山区",
                                           address: "南山区文心五路33号", subtitle: "深圳 · 南山区文心五路33号"))
    }

    func testDianpingShareAndMunicipality() throws {
        let text = "我在大众点评发现了「一口小馆」\n地址：上海市浦东新区世纪大道100号\n快来看看 https://m.dianping.com/shop/example"
        let result = try XCTUnwrap(PlaceLookup.parseShare(text, knownCities: cities))
        XCTAssertEqual(result.city, "上海")
        XCTAssertEqual(result.name, "一口小馆")
        XCTAssertEqual(result.district, "浦东新区")
        XCTAssertEqual(result.address, "浦东新区世纪大道100号")
    }

    func testNormalizesLocalityAndSeparatesDistrictOnlyAddress() throws {
        XCTAssertEqual(PlaceLookup.normalizeCity(" 杭州市 "), "杭州")
        XCTAssertEqual(PlaceLookup.normalizeCity("阿里地区"), "阿里")
        XCTAssertEqual(PlaceLookup.normalizeCity("大理白族自治州"), "大理")
        XCTAssertEqual(PlaceLookup.normalizeCity("恩施土家族苗族自治州"), "恩施")
        XCTAssertEqual(PlaceLookup.normalizeCity("南山区"), "")

        let noCity = "店名：小面店\n地址：武侯区橙子路8号"
        XCTAssertEqual(PlaceLookup.parseShare(noCity, knownCities: cities)?.city, "")
        XCTAssertEqual(PlaceLookup.parseShare(noCity, knownCities: cities, fallbackCity: "成都市")?.city, "成都")
        let full = PlaceLookup.fromAddress(name: "舞房", fullAddress: "浙江省杭州，西湖区黄龙路1号", knownCities: cities)
        XCTAssertEqual(full.city, "杭州")
        XCTAssertEqual(full.address, "西湖区黄龙路1号")
        XCTAssertEqual(PlaceLookup.fromAddress(name: "小馆", fullAddress: "吉林省吉林市船营区北京路1号", knownCities: cities).city, "吉林")
        XCTAssertEqual(PlaceLookup.fromAddress(name: "小馆", fullAddress: "广东深圳南山区文心五路33号", knownCities: cities).city, "深圳")
    }

    func testLinkWithoutTextDoesNotInventARecord() {
        XCTAssertNil(PlaceLookup.parseShare("快来看 https://surl.amap.com/example", knownCities: cities))
    }

    func testBestMatchUsesStreetAndCityToPickTheRightBranch() {
        let wrongStreet = PlaceLookup.fromAddress(name: "橙子咖啡(中心店)", fullAddress: "深圳市南山区橙子路18号", knownCities: cities)
        let wrongCity = PlaceLookup.fromAddress(name: "橙子咖啡(中心店)", fullAddress: "杭州市西湖区文心五路33号", knownCities: cities)
        let correct = PlaceLookup.fromAddress(name: "橙子咖啡(中心店)", fullAddress: "深圳市南山区文心五路33号海岸城二楼", knownCities: cities)
        let candidates = [wrongStreet, wrongCity, correct]

        XCTAssertEqual(PlaceLookup.bestMatch(title: "橙子咖啡（中心店）", subtitle: "文心五路33号",
                                             city: "深圳市", candidates: candidates, knownCities: cities), correct)
        XCTAssertEqual(PlaceLookup.bestMatch(title: "橙子咖啡（中心店）", subtitle: "杭州市 西湖区文心五路33号",
                                             city: "深圳", candidates: candidates, knownCities: cities), wrongCity)
    }

    func testBestMatchRejectsWrongAndAmbiguousResults() {
        let wrongName = PlaceLookup.fromAddress(name: "海岸茶铺", fullAddress: "深圳市南山区文心五路33号", knownCities: cities)
        let wrongStreet = PlaceLookup.fromAddress(name: "橙子咖啡", fullAddress: "深圳市南山区文心五路133号", knownCities: cities)
        let wrongCity = PlaceLookup.fromAddress(name: "橙子咖啡", fullAddress: "杭州市西湖区文心五路33号", knownCities: cities)
        XCTAssertNil(PlaceLookup.bestMatch(title: "橙子咖啡", subtitle: "文心五路33号", city: "深圳",
                                           candidates: [wrongName, wrongStreet, wrongCity], knownCities: cities))
        XCTAssertNil(PlaceLookup.bestMatch(title: "橙子咖啡", subtitle: "", city: "",
                                           candidates: [wrongStreet], knownCities: cities))

        let anotherBranch = PlaceLookup.fromAddress(name: "橙子咖啡", fullAddress: "深圳市南山区橙子路18号", knownCities: cities)
        XCTAssertNil(PlaceLookup.bestMatch(title: "橙子咖啡", subtitle: "深圳市", city: "",
                                           candidates: [wrongStreet, anotherBranch], knownCities: cities))
    }

    func testMapLabelsMatchAdministrativeNames() {
        XCTAssertEqual(PlaceLookup.normalizeCity("兴安盟"), "兴安盟")
        XCTAssertEqual(PlaceLookup.normalizeCity("博尔塔拉蒙古自治州"), "博州")
        XCTAssertEqual(PlaceLookup.normalizeCity("巴音郭楞蒙古自治州"), "巴州")
        XCTAssertEqual(PlaceLookup.normalizeCity("克孜勒苏柯尔克孜自治州"), "克州")
        XCTAssertEqual(PlaceLookup.normalizeCity("海南藏族自治州"), "海南州")
        XCTAssertEqual(PlaceLookup.normalizeCity("臺北市"), "台北")
        XCTAssertEqual(["景德镇市", "萍乡", "新乡市"].map(PlaceLookup.normalizeCity), ["景德镇", "萍乡", "新乡"])
        let result = PlaceLookup.fromAddress(name: "山里小吃", fullAddress: "湖北省神农架林区松柏镇1号", knownCities: cities)
        XCTAssertEqual(result.city, "神农架")
        XCTAssertEqual(result.address, "松柏镇1号")
    }

    func testBestMatchRejectsCityDistrictAndPartialHouseNumberForASingleCandidate() {
        let branch = PlaceLookup.fromAddress(name: "橙子咖啡", fullAddress: "深圳市南山区橙子路18号",
                                             knownCities: cities)
        for subtitle in ["深圳市", "深圳市南山区", "南山区", "8号", "８号"] {
            XCTAssertNil(PlaceLookup.bestMatch(title: branch.name, subtitle: subtitle, city: "深圳",
                                               candidates: [branch], knownCities: cities), subtitle)
        }
        XCTAssertEqual(PlaceLookup.bestMatch(title: branch.name, subtitle: "１８号", city: "深圳",
                                             candidates: [branch], knownCities: cities), branch)
    }

    func testBestMatchAcceptsALandmarkAndChecksTrailingDigitBoundary() {
        let branch = PlaceLookup.fromAddress(name: "橙子咖啡", fullAddress: "深圳市南山区海岸广场80号",
                                             knownCities: cities)
        XCTAssertEqual(PlaceLookup.bestMatch(title: branch.name, subtitle: "南山区海岸广场", city: "深圳",
                                             candidates: [branch], knownCities: cities), branch)
        XCTAssertNil(PlaceLookup.bestMatch(title: branch.name, subtitle: "海岸广场8", city: "深圳",
                                           candidates: [branch], knownCities: cities))
        let anotherBranch = PlaceLookup.fromAddress(name: branch.name, fullAddress: "深圳市南山区海岸广场80号2层",
                                                    knownCities: cities)
        XCTAssertNil(PlaceLookup.bestMatch(title: branch.name, subtitle: "南山区海岸广场80号", city: "深圳",
                                           candidates: [branch, anotherBranch], knownCities: cities))
    }
}
