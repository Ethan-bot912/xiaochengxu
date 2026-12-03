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

const renewalHint = "双击桌面「晓橙序安装」里的「晓程序更新.command」或用 Xcode 覆盖安装";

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
          签名已到期，请{renewalHint}。<strong>千万别卸载 App。</strong>
        </p>
      ) : urgent ? (
        <p className="safety-warn" role="alert">
          快到期啦，记得{renewalHint}。<strong>千万别卸载 App。</strong>
        </p>
      ) : mildReminder ? (
        <p className="safety-hint-dim">{renewalHint}，记得保留旧 App。</p>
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
        <h3 className="hand">为什么每 7 天会到期，怎么续期</h3>
        <span aria-hidden="true" className={`safety-guide-chevron ${expanded ? "open" : ""}`}>
          ⌄
        </span>
      </button>
      {expanded ? (
        <div className="safety-guide-body">
          <div className="safety-guide-item">
            <h4>① 为什么要续期</h4>
            <p>
              个人免费 Apple ID 签名有效期是 7 天，到期后 App 可能打不开。果小橙的数据都存在手机本地，覆盖安装只给打开
              App 的那把「钥匙」续期，记录和照片都还在。
            </p>
          </div>
          <div className="safety-guide-item">
            <h4>② 到期了怎么自己续期</h4>
            <ol className="safety-guide-steps" role="list">
              <li><strong>第 1 步</strong> 用数据线把 iPhone 连到你的 Mac，解锁手机，点「信任这台电脑」。</li>
              <li>
                <strong>第 2 步 · 方式一（最省事）</strong> 打开「桌面 / 晓橙序安装」，双击
                <strong>晓程序更新.command</strong>，按提示回车，等装完就可以了。
              </li>
              <li>
                <strong>第 3 步 · 方式二（直接用 Xcode 点）</strong> 打开「桌面 / 晓橙序安装」里的
                <strong>Xiaochengxu.xcodeproj</strong>。
              </li>
              <li>
                <strong>第 4 步</strong> 点开 Xcode 顶部中间的设备栏，选连着线的 <strong>iPhone 真机</strong>，别选带 Simulator 的名字。
              </li>
              <li>
                <strong>第 5 步</strong> 点左上角的 <strong>▶</strong> 或按 <kbd>⌘+R</kbd>。等进度走完，从手机桌面打开原来的图标。
              </li>
            </ol>
          </div>
          <div className="safety-guide-item safety-guide-danger">
            <h4>③ 千万不能做的事</h4>
            <p>❌ 续期时千万别卸载旧 App，卸载会清空手机上的记录和照片。</p>
            <p>❌ 平时继续用同一个 Apple ID 和包名，换了就读不到旧数据。</p>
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
        <h3 className="hand">收到新更新包怎么升级</h3>
        <span aria-hidden="true" className={`safety-guide-chevron ${expanded ? "open" : ""}`}>
          ⌄
        </span>
      </button>
      {expanded ? (
        <div className="safety-guide-body">
          <div className="safety-guide-item">
            <h4>① 升级第 1 步 · 先备份</h4>
            <p>点本页下面的<strong>「导出备份包(.zip)」</strong>，存到微信或网盘，多一道保险。</p>
          </div>
          <div className="safety-guide-item">
            <h4>② 收到压缩包后</h4>
            <ol className="safety-guide-steps" role="list">
              <li>
                <strong>第 1 步 · 千万别删除手机桌面上的旧 App。</strong>
                只有第一次从别人的签名换成你自己的 Apple ID 时，才先备份、确认备份包已保存，再卸载旧版。以后都直接覆盖安装。
              </li>
              <li>
                <strong>第 2 步</strong> 解压微信收到的新版压缩包，在解压出来的文件夹里双击
                <strong>晓程序更新.command</strong>。首次被 macOS 拦截时，右键点「打开」。仍打不开就到「系统设置 → 隐私与安全性」点「仍要打开」。
              </li>
              <li>
                <strong>第 3 步</strong> 用数据线把 iPhone 连到 Mac，解锁并点「信任」，按终端提示回车。脚本会更新「桌面 / 晓橙序安装」里的代码，
                <strong>完整保留原来的签名和包名</strong>，并尝试编译装到手机上。
              </li>
              <li>
                <strong>第 4 步</strong> 如果终端打开了 Xcode，或你想手动装，请在顶部中间选中 <strong>iPhone 真机</strong>。
                <br />
                第一次用自己的签名安装时，先点左侧蓝色 <strong>Xiaochengxu</strong> → TARGETS → Xiaochengxu →
                Signing &amp; Capabilities。开启自动签名，在 Team 选自己的 Apple ID，再把 Bundle Identifier 改成唯一的包名
                （例如 com.你的拼音.xiaochengxu，这里的拼音要用英文字母），记好以后别改。
              </li>
              <li>
                <strong>第 5 步</strong> 手动安装时按 <kbd>⌘+R</kbd> 或点左上角 <strong>▶</strong>。装好后直接点手机桌面上的图标。
                第一次换了签名的话，打开安全中心点<strong>「从备份还原」</strong>，选刚导出的 .zip。
              </li>
            </ol>
          </div>
        </div>
      ) : null}
    </section>
  );
}

const codexHelpPrompt = "帮我检查桌面上的「晓橙序安装」，配合「晓程序更新.command」或 Xcode 把果小橙更新/重签到我插着数据线的 iPhone 上（千万别卸载手机里原来的 App），遇到签名或信任弹窗也一步步告诉我怎么点。";

function CodexHelp({ showToast }: { showToast: (m: string) => void }) {
  const [manualCopy, setManualCopy] = useState(false);

  async function copyPrompt() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(codexHelpPrompt);
        setManualCopy(false);
        showToast("已复制好，去粘贴给 Codex 就行啦");
        return;
      }
    } catch {
      // App 内的网页也可能没有写入剪贴板的权限。
    }
    setManualCopy(true);
  }

  return (
    <section className="safety-block safety-guide-item" aria-label="操作遇到问题">
      <h3 className="hand">卡住了可以找 Codex</h3>
      <p>遇到 Xcode 报错、找不到真机，或不知道脚本怎么点，打开 Mac 上的 Codex，把下面这段话发给它帮你看看。</p>
      <p className="safety-codex-prompt">{codexHelpPrompt}</p>
      <button type="button" className="safety-action-btn safety-codex-copy" onClick={copyPrompt}>
        复制给 Codex 帮忙
      </button>
      {manualCopy ? <p role="status">长按上面那段话，就能手动选中并复制。</p> : null}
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
          {expired ? "请尽快" : "到期前记得"}{renewalHint}。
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
            <CodexHelp showToast={showToast} />
            <BackupBlock status={status} showToast={showToast} onRestored={onRestored} />
            <ReminderSwitches status={status} showToast={showToast} />
          </>
        )}
      </div>
    </div>
  );
}
