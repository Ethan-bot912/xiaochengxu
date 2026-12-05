import UIKit
import UniformTypeIdentifiers
import UserNotifications

/// Native implementation of this task's "7-day re-sign + backup" safety
/// surface: `getSafetyStatus`, `setSafetyReminders`, `exportBackupZip`,
/// `importBackupZip`. Owns UNUserNotificationCenter scheduling and the
/// system share/import UI (UIActivityViewController /
/// UIDocumentPickerViewController) -- none of this lives in XCXCore because
/// it has no SQLite-visible behavior of its own; it only orchestrates
/// Store's backup methods plus system UI and notifications.
@MainActor
final class XCXSafety: NSObject {
    private let store: Store

    /// `Bundle.main.executableURL`'s last-modification time stands in for
    /// "when this build was signed" -- the simplest available proxy with no
    /// extra entitlements, per this task's instruction. Re-signing (TestFlight/
    /// App Store resubmission, or a new Xcode build) touches the executable,
    /// which naturally resets the 7-day countdown.
    private static let sevenDaysMs: Int64 = 7 * 24 * 60 * 60 * 1000
    private static let oneDayMs: Int64 = 24 * 60 * 60 * 1000
    private static let sixHoursMs: Int64 = 6 * 60 * 60 * 1000

    private static let signReminderIdentifier = "xcx.safety.signReminder"
    private static let signUrgentReminderIdentifier = "xcx.safety.signUrgentReminder"
    private static let backupReminderIdentifier = "xcx.safety.backupReminder"

    /// Keeps the document-picker's delegate alive for the duration of the
    /// system UI flow (UIKit does not retain delegates), and the picker
    /// itself alive so dismissing it does not deallocate things mid-flow.
    private var activeImportPicker: UIDocumentPickerViewController?
    private var activeImportDelegate: ImportPickerDelegate?
    /// Guards against resuming the same continuation twice: a user can pick
    /// a file (delegate callback) and the system can still independently
    /// fire the presentation-controller dismiss callback shortly after, or
    /// vice versa for a swipe-to-dismiss with no pick.
    private var activeImportCompletion: ((URL?) -> Void)?
    /// Set for the duration of either export or import so the two can never
    /// run concurrently -- both touch the same Store/blob state (export
    /// reads it, import replaces it wholesale), and both drive exclusive
    /// system UI (share sheet / document picker) that a double-tap could
    /// otherwise present twice.
    private var backupFlowInFlight = false

    init(store: Store) {
        self.store = store
    }

    // MARK: - Status payload

    struct SafetyStatus: Encodable {
        let signedAtMs: Int64
        let signExpiresAtMs: Int64
        let signDaysLeft: Int
        let signReminderOn: Bool
        let lastBackupAtMs: Int64?
        let totalRecords: Int
        let newRecordsSinceBackup: Int
        let totalBlobBytes: Int64
        let newBlobBytesSinceBackup: Int64
        let backupReminderOn: Bool
        let shouldRemindBackup: Bool
        let backupRemindReason: String?
        let notifPermission: String
    }

    func getSafetyStatus() async throws -> SafetyStatus {
        let status = try await buildStatus()
        await rescheduleNotifications(status: status)
        return status
    }

    func setSafetyReminders(signReminderOn: Bool?, backupReminderOn: Bool?) async throws -> SafetyStatus {
        // Only an attempt to turn a reminder ON needs permission; turning one
        // OFF (false) or leaving it untouched (nil) never requests anything.
        // If the user denies (or has previously denied) notification
        // permission, the switch the caller tried to flip to true is forced
        // back to false -- never silently "on" with no notification able to
        // fire, and never left stuck on a stale value from before this call.
        var resolvedSignOn = signReminderOn
        var resolvedBackupOn = backupReminderOn
        if signReminderOn == true || backupReminderOn == true {
            let granted = try await requestNotificationAuthorizationIfNeeded()
            if !granted {
                if signReminderOn == true { resolvedSignOn = false }
                if backupReminderOn == true { resolvedBackupOn = false }
            }
        }
        try store.setReminderSettings(signReminderOn: resolvedSignOn, backupReminderOn: resolvedBackupOn)
        let status = try await buildStatus()
        await rescheduleNotifications(status: status)
        return status
    }

    private func buildStatus() async throws -> SafetyStatus {
        let nowMs = DateUtil.nowMillis()
        let (signedAtMs, signExpiresAtMs) = Self.signingWindowMs(nowMs: nowMs)
        let signDaysLeft = SafetyPolicy.daysLeft(until: signExpiresAtMs, nowMs: nowMs)

        let stats = try store.getBackupMetaStats()
        let reminders = try store.getReminderSettings()
        let notifPermission = await Self.currentNotifPermission()

        let newRecords = max(0, stats.totalRecords - stats.lastBackupRecords)
        let newBytes = max(0, stats.totalBlobBytes - stats.lastBackupBytes)
        let (should, reason) = SafetyPolicy.evaluateBackupReminder(
            everBackedUp: stats.lastBackupAtMs != nil,
            totalRecords: stats.totalRecords,
            lastBackupAtMs: stats.lastBackupAtMs,
            nowMs: nowMs,
            newRecords: newRecords,
            newBytes: newBytes
        )

        return SafetyStatus(
            signedAtMs: signedAtMs, signExpiresAtMs: signExpiresAtMs, signDaysLeft: signDaysLeft,
            signReminderOn: reminders.signReminderOn,
            lastBackupAtMs: stats.lastBackupAtMs, totalRecords: stats.totalRecords,
            newRecordsSinceBackup: newRecords, totalBlobBytes: stats.totalBlobBytes,
            newBlobBytesSinceBackup: newBytes, backupReminderOn: reminders.backupReminderOn,
            shouldRemindBackup: should, backupRemindReason: reason, notifPermission: notifPermission
        )
    }

    private static func signingWindowMs(nowMs: Int64) -> (signedAtMs: Int64, expiresAtMs: Int64) {
        let profileURL = Bundle.main.bundleURL.appendingPathComponent("embedded.mobileprovision")
        if let data = try? Data(contentsOf: profileURL),
           let window = SafetyPolicy.provisioningWindow(from: data) {
            return window
        }

        // Simulator builds carry no embedded.mobileprovision; fall back to signature
        // or executable timestamp, and avoid flagging a brand-new local build as stale.
        let candidateURLs: [URL?] = [
            Bundle.main.bundleURL.appendingPathComponent("_CodeSignature/CodeResources"),
            Bundle.main.executableURL,
        ]
        for case let url? in candidateURLs {
            if let attrs = try? FileManager.default.attributesOfItem(atPath: url.path),
               let mtime = attrs[.modificationDate] as? Date {
                let signedAtMs = DateUtil.nowMillis(mtime)
                return (signedAtMs, signedAtMs + Self.sevenDaysMs)
            }
        }
        return (nowMs, nowMs + Self.sevenDaysMs)
    }

    // MARK: - Notifications

    private static func currentNotifPermission() async -> String {
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        switch settings.authorizationStatus {
        case .authorized, .provisional, .ephemeral: return "granted"
        case .denied: return "denied"
        case .notDetermined: return "unknown"
        @unknown default: return "unknown"
        }
    }

    @discardableResult
    private func requestNotificationAuthorizationIfNeeded() async throws -> Bool {
        let center = UNUserNotificationCenter.current()
        let settings = await center.notificationSettings()
        if settings.authorizationStatus != .notDetermined {
            return settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional
        }
        return try await center.requestAuthorization(options: [.alert, .sound, .badge])
    }

    /// Clears any previously-scheduled safety notifications and reschedules
    /// based on the CURRENT status. Sign-expiry gets two one-shot local
    /// notifications: a primary one ~1.5 days before `signExpiresAtMs`, and
    /// an urgent one ~6 hours before it (re-signing resets both every time
    /// the app is rebuilt/resubmitted, since `signExpiresAtMs` is itself
    /// recomputed from the executable's mtime). If the app is (re)opened
    /// after a scheduled fire time has already passed -- e.g. right after a
    /// fresh Xcode re-sign+reopen -- the corresponding reminder is instead
    /// fired ASAP (a few seconds out) as a fallback, so the window isn't
    /// silently missed. The primary's ASAP fallback is skipped once we're
    /// already within the urgent window, so a stale reopen doesn't fire both
    /// back-to-back. The backup reminder is a single one-shot notification
    /// once 30 days have passed since the last backup (or since this status
    /// was first computed, if never backed up). Every reminder is a one-shot;
    /// the next `getSafetyStatus`/`setSafetyReminders` call reschedules the
    /// following one once a window has passed.
    private func rescheduleNotifications(status: SafetyStatus) async {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [
            Self.signReminderIdentifier, Self.signUrgentReminderIdentifier, Self.backupReminderIdentifier,
        ])

        guard status.notifPermission == "granted" else { return }
        let nowMs = DateUtil.nowMillis()

        if status.signReminderOn, status.signExpiresAtMs > nowMs {
            let primaryFireAtMs = status.signExpiresAtMs - Int64(1.5 * Double(Self.oneDayMs))
            let urgentFireAtMs = status.signExpiresAtMs - Self.sixHoursMs
            let inUrgentWindow = nowMs >= urgentFireAtMs

            if primaryFireAtMs > nowMs {
                await scheduleSignReminder(afterSeconds: Double(primaryFireAtMs - nowMs) / 1000, center: center)
            } else if !inUrgentWindow {
                // Fell past the primary window (app reopened late) but not
                // yet into the urgent window -- fire it now as a fallback.
                await scheduleSignReminder(afterSeconds: 5, center: center)
            }

            if urgentFireAtMs > nowMs {
                await scheduleUrgentSignReminder(afterSeconds: Double(urgentFireAtMs - nowMs) / 1000, center: center)
            } else {
                // Already inside (or past) the urgent window -- fire it now.
                // This is the only ASAP reminder fired in that case, so a
                // late reopen doesn't get both fallbacks at once.
                await scheduleUrgentSignReminder(afterSeconds: 5, center: center)
            }
        }

        if status.backupReminderOn {
            let baseline = status.lastBackupAtMs ?? nowMs
            let fireAtMs = baseline + SafetyPolicy.thirtyDaysMs
            if fireAtMs > nowMs {
                let content = UNMutableNotificationContent()
                content.title = "该备份一下啦"
                content.body = "已经有一段时间没有备份晓橙序的数据了，记得导出一份保存好。"
                content.sound = .default
                await schedule(content, afterSeconds: Double(fireAtMs - nowMs) / 1000, identifier: Self.backupReminderIdentifier, center: center)
            }
        }
    }

    private func scheduleSignReminder(afterSeconds seconds: Double, center: UNUserNotificationCenter) async {
        let content = UNMutableNotificationContent()
        content.title = "晓橙序签名即将到期"
        content.body = "再过不久就要重新签名啦，记得打开 App 刷新一下。"
        content.sound = .default
        await schedule(content, afterSeconds: seconds, identifier: Self.signReminderIdentifier, center: center)
    }

    private func scheduleUrgentSignReminder(afterSeconds seconds: Double, center: UNUserNotificationCenter) async {
        let content = UNMutableNotificationContent()
        content.title = "晓橙序签名即将失效！"
        content.body = "签名很快就要失效啦，请尽快用电脑上的 Sideloadly 覆盖更新，千万不要卸载 App，否则本地数据会丢失。"
        content.sound = .default
        await schedule(content, afterSeconds: seconds, identifier: Self.signUrgentReminderIdentifier, center: center)
    }

    private func schedule(_ content: UNMutableNotificationContent, afterSeconds seconds: Double, identifier: String, center: UNUserNotificationCenter) async {
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(seconds, 1), repeats: false)
        let request = UNNotificationRequest(identifier: identifier, content: content, trigger: trigger)
        try? await center.add(request)
    }

    // MARK: - Export

    func exportBackupZip(from presenter: UIViewController) async throws -> [String: Any] {
        guard !backupFlowInFlight else { throw XCXError.invalidArgs("正在处理备份，请稍候") }
        backupFlowInFlight = true
        defer { backupFlowInFlight = false }
        let statsBefore = try store.getBackupMetaStats()
        let nowMs = DateUtil.nowMillis()
        let data = try store.exportBackupZipData(nowMs: nowMs)

        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd"
        let fileName = "晓橙序备份-\(formatter.string(from: Date(timeIntervalSince1970: Double(nowMs) / 1000))).zip"
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(fileName)
        try data.write(to: url, options: .atomic)

        let completed = await presentActivity(for: url, from: presenter)
        if completed {
            try store.recordBackupSuccess(atMs: nowMs, records: statsBefore.totalRecords, bytes: statsBefore.totalBlobBytes)
            let status = try await buildStatus()
            await rescheduleNotifications(status: status)
            return ["exported": true, "status": try statusDict(status)]
        }
        return ["exported": false, "cancelled": true, "status": try statusDict(try await buildStatus())]
    }

    private func presentActivity(for url: URL, from presenter: UIViewController) async -> Bool {
        await withCheckedContinuation { continuation in
            let activity = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            activity.completionWithItemsHandler = { _, completed, _, _ in
                continuation.resume(returning: completed)
            }
            if let popover = activity.popoverPresentationController {
                popover.sourceView = presenter.view
                popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 0, height: 0)
            }
            presenter.present(activity, animated: true)
        }
    }

    // MARK: - Import

    func importBackupZip(from presenter: UIViewController) async throws -> [String: Any] {
        guard !backupFlowInFlight else { throw XCXError.invalidArgs("正在处理备份，请稍候") }
        backupFlowInFlight = true
        defer { backupFlowInFlight = false }
        guard let pickedUrl = await presentDocumentPicker(from: presenter) else {
            return ["imported": false, "cancelled": true]
        }
        let data: Data
        do {
            data = try Data(contentsOf: pickedUrl)
        } catch {
            return ["imported": false, "status": "读取所选文件失败"]
        }

        let inspection: BackupInspection
        do {
            inspection = try store.inspectBackupZipData(data)
        } catch {
            return ["imported": false, "status": error.localizedDescription]
        }

        guard await confirmRestore(inspection, from: presenter) else {
            return ["imported": false, "cancelled": true]
        }

        let result: RestoreResult
        do {
            result = try store.restoreBackupZipData(data, nowMs: DateUtil.nowMillis())
        } catch {
            return ["imported": false, "status": error.localizedDescription]
        }
        _ = result
        // restoreBackupZipData already moved the backup baseline forward
        // (via recordBackupSuccess internally) -- the 30-day backup-reminder
        // window must restart from here too, or it'd keep firing against
        // the pre-restore baseline.
        if let refreshedStatus = try? await buildStatus() {
            await rescheduleNotifications(status: refreshedStatus)
        }
        return [
            "imported": true,
            "summary": [
                "shops": inspection.shopCount,
                "wishlist": inspection.wishCount,
                "cards": inspection.cardCount,
                "dances": inspection.danceCount,
                "moods": inspection.moodCount,
                "photos": inspection.blobCount,
            ],
        ]
    }

    private func presentDocumentPicker(from presenter: UIViewController) async -> URL? {
        await withCheckedContinuation { continuation in
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.zip], asCopy: true)
            let finish: (URL?) -> Void = { [weak self] url in
                guard let self, self.activeImportCompletion != nil else { return }
                self.activeImportCompletion = nil
                self.activeImportPicker = nil
                self.activeImportDelegate = nil
                continuation.resume(returning: url)
            }
            activeImportCompletion = finish
            let delegate = ImportPickerDelegate(onPick: finish)
            picker.delegate = delegate
            picker.allowsMultipleSelection = false
            // Covers the swipe-to-dismiss gesture, which fires neither
            // delegate callback below and would otherwise hang this
            // continuation forever.
            picker.presentationController?.delegate = self
            // UIKit does not retain the delegate or (once dismissed) the
            // picker itself -- hold both until the callback fires so ARC
            // does not tear them down mid-flow.
            self.activeImportPicker = picker
            self.activeImportDelegate = delegate
            presenter.present(picker, animated: true)
        }
    }

    private func confirmRestore(_ inspection: BackupInspection, from presenter: UIViewController) async -> Bool {
        await withCheckedContinuation { continuation in
            let mb = Double(inspection.totalBytes) / (1024 * 1024)
            let message = """
            店铺 \(inspection.shopCount) 条 · 想吃清单 \(inspection.wishCount) 条
            收藏卡 \(inspection.cardCount) 张 · 跳舞记录 \(inspection.danceCount) 条
            心情记录 \(inspection.moodCount) 条 · 照片 \(inspection.blobCount) 张（约 \(String(format: "%.1f", mb)) MB）

            恢复后会覆盖当前手机上的全部数据，确定要恢复这份备份吗？
            """
            let alert = UIAlertController(title: "确认恢复备份", message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in continuation.resume(returning: false) })
            alert.addAction(UIAlertAction(title: "恢复", style: .destructive) { _ in continuation.resume(returning: true) })
            presenter.present(alert, animated: true)
        }
    }

    private func statusDict(_ status: SafetyStatus) throws -> [String: Any] {
        let data = try JSONEncoder().encode(status)
        return (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
    }
}

extension XCXSafety: UIAdaptivePresentationControllerDelegate {
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        activeImportCompletion?(nil)
    }
}

/// `UIDocumentPickerViewController`'s delegate must be a class instance kept
/// alive by the caller (see `XCXSafety.activeImportDelegate`); this just
/// forwards the one outcome `importBackupZip` cares about.
private final class ImportPickerDelegate: NSObject, UIDocumentPickerDelegate {
    private let onPick: (URL?) -> Void

    init(onPick: @escaping (URL?) -> Void) {
        self.onPick = onPick
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        onPick(urls.first)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        onPick(nil)
    }
}
