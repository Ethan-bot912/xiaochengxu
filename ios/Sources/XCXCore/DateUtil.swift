import Foundation

/// Local dates use the same YYYY-MM-DD format as the web client.
public enum DateUtil {
    public static func isoString(from date: Date, calendar: Calendar = .current) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 1970, c.month ?? 1, c.day ?? 1)
    }

    private static let isoRegexPattern = #"\A[0-9]{4}-[0-9]{2}-[0-9]{2}\z"#

    public static func isValidIso(_ s: String) -> Bool {
        s.range(of: isoRegexPattern, options: .regularExpression) != nil
    }

    /// YYYY-MM-DD strings sort lexicographically the same as chronologically,
    /// so plain string comparison is correct here (same trick the original
    /// `actions.ts` used server-side).
    public static func isFuture(_ iso: String, today: String) -> Bool {
        iso > today
    }

    static func validateIso(_ iso: String, today: String? = nil) throws {
        guard isValidIso(iso) else { throw XCXError.invalidArgs("日期格式应为 YYYY-MM-DD") }
        if let today, isFuture(iso, today: today) { throw XCXError.futureDate }
    }

    public static func nowMillis(_ date: Date = Date()) -> Int64 {
        Int64((date.timeIntervalSince1970 * 1000).rounded())
    }
}
