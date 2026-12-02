import XCTest
@testable import XCXCore

final class SafetyPolicyTests: XCTestCase {
    private let oneDayMs = SafetyPolicy.oneDayMs
    private let now: Int64 = 1_700_000_000_000

    // MARK: - Never backed up / total records threshold (200)

    func testNeverBackedUpBelowThresholdDoesNotRemind() {
        let (should, reason) = SafetyPolicy.evaluateBackupReminder(
            everBackedUp: false, totalRecords: 199, lastBackupAtMs: nil, nowMs: now, newRecords: 0, newBytes: 0
        )
        XCTAssertFalse(should)
        XCTAssertNil(reason)
    }

    func testNeverBackedUpAtThresholdReminds() {
        let (should, reason) = SafetyPolicy.evaluateBackupReminder(
            everBackedUp: false, totalRecords: 200, lastBackupAtMs: nil, nowMs: now, newRecords: 0, newBytes: 0
        )
        XCTAssertTrue(should)
        XCTAssertNotNil(reason)
    }

    // MARK: - Days since last backup threshold (30)

    func testDaysSinceBackupBelowThresholdDoesNotRemind() {
        let lastBackup = now - 29 * oneDayMs
        let (should, _) = SafetyPolicy.evaluateBackupReminder(
            everBackedUp: true, totalRecords: 1, lastBackupAtMs: lastBackup, nowMs: now, newRecords: 0, newBytes: 0
        )
        XCTAssertFalse(should)
    }

    func testDaysSinceBackupAtThresholdReminds() {
        let lastBackup = now - 30 * oneDayMs
        let (should, reason) = SafetyPolicy.evaluateBackupReminder(
            everBackedUp: true, totalRecords: 1, lastBackupAtMs: lastBackup, nowMs: now, newRecords: 0, newBytes: 0
        )
        XCTAssertTrue(should)
        XCTAssertNotNil(reason)
    }

    // MARK: - New records since backup threshold (100)

    func testNewRecordsBelowThresholdDoesNotRemind() {
        let (should, _) = SafetyPolicy.evaluateBackupReminder(
            everBackedUp: true, totalRecords: 1000, lastBackupAtMs: now, nowMs: now, newRecords: 99, newBytes: 0
        )
        XCTAssertFalse(should)
    }

    func testNewRecordsAtThresholdReminds() {
        let (should, reason) = SafetyPolicy.evaluateBackupReminder(
            everBackedUp: true, totalRecords: 1000, lastBackupAtMs: now, nowMs: now, newRecords: 100, newBytes: 0
        )
        XCTAssertTrue(should)
        XCTAssertNotNil(reason)
    }

    // MARK: - New photo bytes since backup threshold (500 MB)

    func testNewBytesBelowThresholdDoesNotRemind() {
        let bytes: Int64 = 499 * 1024 * 1024
        let (should, _) = SafetyPolicy.evaluateBackupReminder(
            everBackedUp: true, totalRecords: 1000, lastBackupAtMs: now, nowMs: now, newRecords: 0, newBytes: bytes
        )
        XCTAssertFalse(should)
    }

    func testNewBytesAtThresholdReminds() {
        let bytes: Int64 = 500 * 1024 * 1024
        let (should, reason) = SafetyPolicy.evaluateBackupReminder(
            everBackedUp: true, totalRecords: 1000, lastBackupAtMs: now, nowMs: now, newRecords: 0, newBytes: bytes
        )
        XCTAssertTrue(should)
        XCTAssertNotNil(reason)
    }

    // MARK: - Priority / independence sanity

    func testAlreadyBackedUpDoesNotTriggerNeverBackedUpRule() {
        // Even with totalRecords far above 200, having backed up before means
        // the "never backed up" branch must not fire.
        let (should, _) = SafetyPolicy.evaluateBackupReminder(
            everBackedUp: true, totalRecords: 10_000, lastBackupAtMs: now, nowMs: now, newRecords: 0, newBytes: 0
        )
        XCTAssertFalse(should)
    }
}
