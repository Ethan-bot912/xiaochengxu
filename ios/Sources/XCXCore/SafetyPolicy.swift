import Foundation

/// Pure threshold logic for the backup reminder, split out of `XCXSafety` so
/// `swift test` can exercise these 4 boundary conditions directly on macOS
/// without pulling in UIKit/UserNotifications (which only build for iOS).
/// `XCXSafety.buildStatus` is the sole caller on the app side.
public enum SafetyPolicy {
    public static let oneDayMs: Int64 = 24 * 60 * 60 * 1000
    public static let thirtyDaysMs: Int64 = 30 * oneDayMs

    /// Never backed up, and total records have reached this many.
    public static let neverBackedUpRecordsThreshold = 200
    /// Days since the last backup.
    public static let daysSinceBackupThreshold: Int64 = 30
    /// New records accumulated since the last backup.
    public static let newRecordsThreshold = 100
    /// New shop/dance photo bytes accumulated since the last backup.
    public static let newBytesThreshold: Int64 = 500 * 1024 * 1024

    /// Remind when the user has NEVER backed up and already has
    /// `neverBackedUpRecordsThreshold`+ records, OR it has been
    /// `daysSinceBackupThreshold`+ days since the last backup, OR
    /// `newRecordsThreshold`+ new records have accumulated since then, OR
    /// `newBytesThreshold`+ of new photo data has accumulated since then.
    /// Checked in this order; the first matching rule wins.
    public static func evaluateBackupReminder(
        everBackedUp: Bool, totalRecords: Int, lastBackupAtMs: Int64?, nowMs: Int64, newRecords: Int, newBytes: Int64
    ) -> (shouldRemind: Bool, reason: String?) {
        if !everBackedUp && totalRecords >= neverBackedUpRecordsThreshold {
            return (true, "你还没有备份过，已经记录了 \(totalRecords) 条数据啦")
        }
        if let lastBackupAtMs {
            let daysSince = (nowMs - lastBackupAtMs) / oneDayMs
            if daysSince >= daysSinceBackupThreshold {
                return (true, "距离上次备份已经 \(daysSince) 天了")
            }
        }
        if newRecords >= newRecordsThreshold {
            return (true, "自上次备份后新增了 \(newRecords) 条记录")
        }
        if newBytes >= newBytesThreshold {
            let mb = Double(newBytes) / (1024 * 1024)
            return (true, "自上次备份后新增了约 \(String(format: "%.0f", mb)) MB 的照片")
        }
        return (false, nil)
    }
}
