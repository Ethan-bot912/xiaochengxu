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

    // MARK: - Provisioning profile window parsing

    func testProvisioningWindowParsesCMSWrappedPlistDatesAndRoundsDaysUp() {
        let plist = """
        <?xml version="1.0" encoding="UTF-8"?>
        <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
        <plist version="1.0">
        <dict>
            <key>CreationDate</key>
            <date>2026-12-04T13:00:00Z</date>
            <key>ExpirationDate</key>
            <date>2026-12-11T13:00:00Z</date>
        </dict>
        </plist>
        """
        var cmsWrapped = Data([0x30, 0x82, 0x01, 0x00])
        cmsWrapped.append(Data(plist.utf8))
        cmsWrapped.append(Data([0x31, 0x00, 0xFF]))

        let window = SafetyPolicy.provisioningWindow(from: cmsWrapped)
        XCTAssertNotNil(window)
        XCTAssertEqual(window!.expiresAtMs - window!.signedAtMs, 7 * oneDayMs)
        XCTAssertEqual(SafetyPolicy.daysLeft(until: window!.expiresAtMs, nowMs: window!.signedAtMs + 60_000), 7)
        XCTAssertEqual(SafetyPolicy.daysLeft(until: window!.expiresAtMs, nowMs: window!.expiresAtMs - 1_000), 1)
        XCTAssertEqual(SafetyPolicy.daysLeft(until: window!.expiresAtMs, nowMs: window!.expiresAtMs + 60_000), 0)
    }

    func testProvisioningWindowReturnsNilForCorruptOrInvertedDates() {
        XCTAssertNil(SafetyPolicy.provisioningWindow(from: Data("not a profile".utf8)))
        let inverted = """
        <plist version="1.0"><dict>
          <key>CreationDate</key><date>2026-12-11T13:00:00Z</date>
          <key>ExpirationDate</key><date>2026-12-04T13:00:00Z</date>
        </dict></plist>
        """
        XCTAssertNil(SafetyPolicy.provisioningWindow(from: Data(inverted.utf8)))
    }
}
