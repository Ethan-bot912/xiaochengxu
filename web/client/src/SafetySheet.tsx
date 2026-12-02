import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLayerFocus } from "./useLayerFocus";
import {
  exportBackupZip,
  getSafetyStatus,
  importBackupZip,
  setSafetyReminders,
  type SafetyStatus,
} from "./rpc";

function formatDateTime(ms: number): string {
  if (!ms) return "从未";
  return new Date(ms).toLocaleString("zh-CN", {
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatBytes(bytes: number): string {
  if (!bytes) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

// NOTE: 重签/证书到期提醒涉及的「必须 Xcode 覆盖安装、不可先卸载」是业务上的强约束，
// 这里只在文案里提示，具体阻断逻辑（比如判断当前是否通过 TestFlight/企业签等）
// 未见原生端实现，等桥接对接后再核对。
function SignCountdown({ status }: { status: SafetyStatus }) {
  const expired = status.signDaysLeft <= 0;
  const urgent = status.signDaysLeft <= 2;
  const mildReminder = status.signDaysLeft >= 3 && status.signDaysLeft <= 7;
  return (
    <section className="safety-block safety-sign" aria-label="签名有效期">
      <h3 className="hand">签名还剩 {Math.max(0, status.signDaysLeft)} 天</h3>
      <p className="sheet-hint">
        签名时间：{formatDateTime(status.signedAtMs)} · 到期：{formatDateTime(status.signExpiresAtMs)}
      </p>
      {expired ? (
        <p className="safety-warn safety-warn-critical" role="alert">
          已到或超过 7 天，随时可能打不开，请立刻用 Xcode 覆盖安装，<strong>千万别卸载</strong>。
        </p>
      ) : urgent ? (
        <p className="safety-warn" role="alert">
          快到期啦，到期前记得用 Xcode 直接覆盖安装一遍，<strong>千万别先卸载</strong>，不然本地数据会丢。
        </p>
      ) : mildReminder ? (
        <p className="safety-hint-dim">重签请用 Xcode 覆盖安装，切勿先卸载</p>
      ) : null}
    </section>
  );
}

function SignGuide({
  status,
  initialExpandGuide,
}: {
  status: SafetyStatus;
  initialExpandGuide?: boolean;
}) {
  const autoExpand = status.signDaysLeft <= 2 || Boolean(initialExpandGuide);
  const [expanded, setExpanded] = useState(autoExpand);
  useEffect(() => {
    if (autoExpand) setExpanded(true);
  }, [autoExpand]);

  return (
    <section className="safety-block safety-guide" aria-label="重签说明与教程">
      <button
        type="button"
        className="safety-guide-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <h3 className="hand">为什么每 7 天要重签 &amp; 操作教程</h3>
        <span aria-hidden="true" className={`safety-guide-chevron ${expanded ? "open" : ""}`}>
          ⌄
        </span>
      </button>
      {expanded ? (
        <div className="safety-guide-body">
          <div className="safety-guide-item">
            <h4>① 为什么要重签</h4>
            <p>
              苹果给个人免费签名只有 7 天有效期，果小橙的数据全部存在手机本地，没有云端同步。重签不会动你的数据，只是给「打开 App
              的钥匙」续期而已。
            </p>
          </div>
          <div className="safety-guide-item">
            <h4>② 超时没重签会怎样</h4>
            <p>
              到期后图标可能点不开，或者提示「无法验证」「不再可用」。别慌，只要没卸载，数据都还好好地在手机里，用 Xcode
              覆盖安装回去就能恢复正常打开。
            </p>
          </div>
          <div className="safety-guide-item safety-guide-danger">
            <h4>③ 绝对不能做的事</h4>
            <p>❌ 千万别卸载 / 删除这个 App —— 会把本地的 SQLite 数据和所有照片永久清空，没法找回。</p>
            <p>❌ 千万别换 Apple ID 或者改 Bundle ID 重新安装 —— 一样会变成一个新 App，读不到旧数据。</p>
            <p>⚠️ 重签前建议先顺手点上面的「导出备份包(.zip)」，多一道保险。</p>
          </div>
          <div className="safety-guide-item">
            <h4>④ Xcode 覆盖安装 4 步教程</h4>
            <ol className="safety-guide-steps">
              <li>用原来的 Xcode 项目，手机用数据线连上电脑，在 Xcode 顶部选中你的设备。</li>
              <li>点左上角的运行 ▶ 按钮（或 Product → Run），等它编译。</li>
              <li>Xcode 会直接把新签名的 App 覆盖装到手机上，等进度条走完。</li>
              <li>装完直接点桌面图标打开，之前的记录、照片都原样还在。</li>
            </ol>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function UpdateGuide() {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="safety-block safety-guide" aria-label="安装包更新教程">
      <button
        type="button"
        className="safety-guide-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <h3 className="hand">收到新安装包怎么更新（手机发包 / 升级不丢数据）</h3>
        <span aria-hidden="true" className={`safety-guide-chevron ${expanded ? "open" : ""}`}>
          ⌄
        </span>
      </button>
      {expanded ? (
        <div className="safety-guide-body">
          <div className="safety-guide-item safety-guide-danger">
            <h4>① 更新原则</h4>
            <p>
              不管是手机收到新安装包（.ipa），还是连电脑更新，都要用<strong>原来的 Apple ID 和 Bundle ID（安装包标识）</strong>，
              保持原来的签名团队，直接覆盖安装。<strong>千万别先卸载桌面上的旧 App</strong>，这样才能保留本地记录和照片。
            </p>
          </div>
          <div className="safety-guide-item">
            <h4>② 先备份一份</h4>
            <p>升级前先点安全中心里的「导出备份包(.zip)」，把备份包存到网盘或微信，多一层保险。</p>
          </div>
          <div className="safety-guide-item">
            <h4>③ 手机上收到 .ipa 后怎么装</h4>
            <ol className="safety-guide-steps">
              <li>在 AltStore、SideStore 或原来的开发者签名工具里导入新 .ipa，直接覆盖安装。</li>
              <li>也可以把手机连到电脑，在原来的 Xcode 项目中选中这台手机，按 <kbd>⌘+R</kbd> 直接覆盖运行。</li>
              <li>装完直接点桌面上原来的果小橙图标打开。</li>
            </ol>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function BackupBlock({
  status,
  showToast,
  onRestored,
}: {
  status: SafetyStatus;
  showToast: (m: string) => void;
  onRestored: () => void;
}) {
  const queryClient = useQueryClient();
  const exportMut = useMutation({
    mutationFn: exportBackupZip,
    onSuccess: (res) => {
      queryClient.setQueryData(["safetyStatus"], res.status);
      if (res.exported) showToast("备份包导出好啦");
      else if (!res.cancelled) showToast(res.error ?? "导出失败，再试一次吧");
    },
    onError: () => showToast("导出失败，再试一次吧"),
  });
  const importMut = useMutation({
    mutationFn: () => importBackupZip(),
    onSuccess: (res) => {
      queryClient.setQueryData(["safetyStatus"], res.status);
      if (res.imported) {
        const s = res.summary;
        const total = s ? s.shops + s.wishlist + s.cards + s.dances + s.moods + s.photos : 0;
        showToast(`还原成功，找回了 ${total} 条记录`);
        onRestored();
      } else if (!res.cancelled) {
        showToast(res.error ?? "还原失败，再试一次吧");
      }
    },
    onError: () => showToast("还原失败，再试一次吧"),
  });
  const busy = exportMut.isPending || importMut.isPending;

  return (
    <section className="safety-block safety-backup" aria-label="备份">
      <h3 className="hand">备份</h3>
      <p className="sheet-hint">
        上次备份：{formatDateTime(status.lastBackupAtMs)}
        <br />
        共 {status.totalRecords} 条记录（新增 {status.newRecordsSinceBackup}）· 照片共 {formatBytes(status.totalBlobBytes)}（新增{" "}
        {formatBytes(status.newBlobBytesSinceBackup)}）
      </p>
      {status.shouldRemindBackup ? (
        <p className="safety-warn">{status.backupRemindReason || "建议备份一下啦"}</p>
      ) : null}
      <div className="safety-backup-actions">
        <button
          type="button"
          className="safety-action-btn"
          disabled={busy}
          onClick={() => exportMut.mutate()}
        >
          导出备份包(.zip)
        </button>
        <button
          type="button"
          className="safety-action-btn"
          disabled={busy}
          onClick={() => importMut.mutate()}
        >
          从备份还原
        </button>
      </div>
    </section>
  );
}

function ReminderSwitches({
  status,
  showToast,
}: {
  status: SafetyStatus;
  showToast: (m: string) => void;
}) {
  const queryClient = useQueryClient();
  const mut = useMutation({
    mutationFn: setSafetyReminders,
    onSuccess: (res) => {
      queryClient.setQueryData(["safetyStatus"], res);
      if (res.notifPermission === "denied") {
        showToast("通知权限被关闭了，去系统设置里给果小橙开一下吧");
      }
    },
    onError: () => showToast("设置失败，再试一次吧"),
  });

  const toggle = (key: "signReminderOn" | "backupReminderOn", current: boolean) => {
    if (status.notifPermission === "denied" && !current) {
      showToast("通知权限被关闭了，去系统设置里给果小橙开一下吧");
      return;
    }
    mut.mutate({ [key]: !current });
  };

  return (
    <section className="safety-block safety-reminders" aria-label="提醒设置">
      <button
        type="button"
        className="haptic-switch"
        role="switch"
        aria-checked={status.signReminderOn}
        onClick={() => toggle("signReminderOn", status.signReminderOn)}
      >
        <span aria-hidden="true" className="haptic-switch-dot" />
        提前提醒重签 <span aria-hidden="true">{status.signReminderOn ? "开" : "关"}</span>
      </button>
      <button
        type="button"
        className="haptic-switch"
        role="switch"
        aria-checked={status.backupReminderOn}
        onClick={() => toggle("backupReminderOn", status.backupReminderOn)}
      >
        <span aria-hidden="true" className="haptic-switch-dot" />
        提醒备份 <span aria-hidden="true">{status.backupReminderOn ? "开" : "关"}</span>
      </button>
      {status.notifPermission === "denied" ? (
        <p className="sheet-hint">通知权限被关闭了，去设置里开启后提醒才能正常推送。</p>
      ) : null}
    </section>
  );
}

export function SignExpiryModal({
  status,
  covered,
  onGoGuide,
  onDismiss,
}: {
  status: SafetyStatus;
  covered: boolean;
  onGoGuide: () => void;
  onDismiss: () => void;
}) {
  const primaryButton = useRef<HTMLButtonElement>(null);
  const focus = useLayerFocus(covered, () => primaryButton.current);
  const expired = status.signDaysLeft <= 0;

  return (
    <div
      {...focus}
      className="sheet sign-expiry-modal"
      role="alertdialog"
      aria-modal="true"
      aria-label="签名即将到期提醒"
      inert={covered}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onDismiss();
        }
      }}
    >
      <div className="sign-expiry-card">
        <div className="sign-expiry-icon" aria-hidden="true">
          ⚠️
        </div>
        <h2 className="hand">{expired ? "签名已到期" : `签名还剩 ${Math.max(0, status.signDaysLeft)} 天`}</h2>
        <p className="sign-expiry-text">
          {expired ? "随时可能打不开了，请尽快用 Xcode 覆盖安装一遍。" : "快到期啦，到期前记得用 Xcode 覆盖安装一遍。"}
        </p>
        <p className="sign-expiry-danger">
          <strong>千万别卸载 App</strong>，卸载会把本地照片和记录永久清空。
        </p>
        <div className="sign-expiry-actions">
          <button
            type="button"
            className="sign-expiry-btn sign-expiry-btn-primary"
            ref={primaryButton}
            onClick={onGoGuide}
          >
            去看重签教程
          </button>
          <button type="button" className="sign-expiry-btn sign-expiry-btn-ghost" onClick={onDismiss}>
            这次先知道了
          </button>
        </div>
      </div>
    </div>
  );
}

export function SafetySheet({
  close,
  covered,
  showToast,
  initialExpandGuide,
}: {
  close: () => void;
  covered: boolean;
  showToast: (m: string) => void;
  initialExpandGuide?: boolean;
}) {
  const queryClient = useQueryClient();
  const closeButton = useRef<HTMLButtonElement>(null);
  const focus = useLayerFocus(covered, () => closeButton.current);
  const { data: status, isLoading } = useQuery({
    queryKey: ["safetyStatus"],
    queryFn: getSafetyStatus,
  });

  const onRestored = () => {
    queryClient.invalidateQueries({ queryKey: ["state"] });
  };

  return (
    <div
      {...focus}
      className="sheet safety-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="安全中心"
      inert={covered}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="sheet-grabber" aria-hidden="true" />
      <div className="sheet-form-body safety-sheet-body">
        <button type="button" className="sheet-close" ref={closeButton} aria-label="关闭" onClick={close}>
          ×
        </button>
        <h2 className="hand">安全中心</h2>
        {isLoading || !status ? (
          <p className="sheet-hint">正在查看情况…</p>
        ) : (
          <>
            <SignCountdown status={status} />
            <SignGuide status={status} initialExpandGuide={initialExpandGuide} />
            <UpdateGuide />
            <BackupBlock status={status} showToast={showToast} onRestored={onRestored} />
            <ReminderSwitches status={status} showToast={showToast} />
          </>
        )}
      </div>
    </div>
  );
}
