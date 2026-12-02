import { useRef } from "react";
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
  const urgent = status.signDaysLeft <= 2;
  const mildReminder = status.signDaysLeft >= 3 && status.signDaysLeft <= 7;
  return (
    <section className="safety-block safety-sign" aria-label="签名有效期">
      <h3 className="hand">签名还剩 {Math.max(0, status.signDaysLeft)} 天</h3>
      <p className="sheet-hint">
        签名时间：{formatDateTime(status.signedAtMs)} · 到期：{formatDateTime(status.signExpiresAtMs)}
      </p>
      {urgent ? (
        <p className="safety-warn" role="alert">
          快到期啦，到期前记得用 Xcode 直接覆盖安装一遍，<strong>千万别先卸载</strong>，不然本地数据会丢。
        </p>
      ) : mildReminder ? (
        <p className="safety-hint-dim">重签请用 Xcode 覆盖安装，切勿先卸载</p>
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

export function SafetySheet({
  close,
  covered,
  showToast,
}: {
  close: () => void;
  covered: boolean;
  showToast: (m: string) => void;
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
            <BackupBlock status={status} showToast={showToast} onRestored={onRestored} />
            <ReminderSwitches status={status} showToast={showToast} />
          </>
        )}
      </div>
    </div>
  );
}
