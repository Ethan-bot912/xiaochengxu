import XCTest
@testable import XCXCore

final class ExternalMapTests: XCTestCase {
    func testURLSchemesEncodeAndDeduplicateThePlace() throws {
        let encoded = "%E5%B9%BF%E5%B7%9E%20A%26B%2B%23%3F"
        let apple = "maps://?q=\(encoded)"
        let targets = [
            "apple": apple,
            "amap": "iosamap://poi?sourceApplication=xiaochengxu&name=\(encoded)&dev=0",
            "dianping": "dianping://search?keyword=\(encoded)",
        ]
        for (app, target) in targets {
            let req = try JSONDecoder().decode(OpenExternalMapRequest.self, from: Data("""
                {"app":"\(app)","query":" A&B+#? ","city":" 广州 ","address":"广州"}
                """.utf8))
            let urls = try req.urls()
            XCTAssertEqual(urls.target.absoluteString, target)
            XCTAssertEqual(urls.apple.absoluteString, apple)
        }
    }

    func testMapCanSearchWithOnlyCityAndKeepsPlaceOrder() throws {
        let req = try JSONDecoder().decode(OpenExternalMapRequest.self, from: Data("""
            {"app":"apple","query":"","city":"Guangzhou","address":"Orange Road"}
            """.utf8))
        XCTAssertEqual(try req.urls().target.absoluteString, "maps://?q=Guangzhou%20Orange%20Road")
    }

    func testMapRejectsInvalidAppAndMissingPlace() throws {
        let decoder = JSONDecoder()
        for json in [#"{"app":"unknown","query":"abc"}"#, #"{"app":"apple","query":42}"#, #"{"app":"apple"}"#] {
            XCTAssertThrowsError(try decoder.decode(OpenExternalMapRequest.self, from: Data(json.utf8)))
        }
        let req = try decoder.decode(OpenExternalMapRequest.self, from: Data("""
            {"app":"apple","query":"  ","city":"","address":"孤立的地址"}
            """.utf8))
        XCTAssertThrowsError(try req.urls()) { error in
            XCTAssertEqual(error as? XCXError, .invalidArgs("先填写地点"))
        }
    }
}
