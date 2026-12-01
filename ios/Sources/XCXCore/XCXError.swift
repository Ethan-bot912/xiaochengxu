import Foundation

public enum XCXError: Error, LocalizedError, Equatable {
    case database(String)
    case futureDate
    case invalidArgs(String)
    case notFound(String)

    public var errorDescription: String? {
        switch self {
        case .database(let m): return m
        case .futureDate: return "日期不能是未来"
        case .invalidArgs(let m): return m
        case .notFound(let m): return m
        }
    }
}
