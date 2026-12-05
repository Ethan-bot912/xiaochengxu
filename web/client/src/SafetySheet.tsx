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

const renewalHint = "用电脑上的 Sideloadly（或同 Wi-Fi 自动续签）覆盖安装";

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
              个人免费 Apple ID 签名有效期是 7 天，到期后 App 可能打不开。果小橙的数据都存在手机本地，用 Sideloadly
              重新签一下只是给打开 App 的「钥匙」续期，记录和照片都还在。
            </p>
          </div>
          <div className="safety-guide-item">
            <h4>② 怎么用 Sideloadly 续期</h4>
            <ol className="safety-guide-steps" role="list">
              <li>
                <strong>自动续签（最省事）</strong> 曾在 Mac「访达」连线勾选过「Wi-Fi 时显示此 iPhone」，并点亮 Sideloadly 左下角
                <strong>Start 旁的循环图标（↻）</strong> 时，手机和 Mac 在同一 Wi-Fi 下会由 Sideloadly Daemon 自动刷新。
              </li>
              <li>
                <strong>第 1 步（手动插线）</strong> 用数据线把 iPhone 连到 Mac，解锁手机，点「信任这台电脑」。
              </li>
              <li>
                <strong>第 2 步</strong> 打开 Mac 上的 <strong>Sideloadly</strong>，确认 <strong>iDevice</strong>{" "}
                选到你的手机、<strong>Apple ID</strong> 填原来的账号，把手头最新的 <strong>.ipa</strong> 拖进去。
              </li>
              <li>
                <strong>第 3 步</strong> 点开 <strong>Advanced Options</strong> 确认 <strong>Use automatic bundle ID</strong>{" "}
                保持勾着，点 <strong>Start</strong>；显示 <strong>Done</strong> 就续好了，直接回手机点原来的图标。
              </li>
            </ol>
          </div>
          <div className="safety-guide-item safety-guide-danger">
            <h4>③ 千万不能做的事</h4>
            <p>❌ 续期时千万别卸载旧 App，卸载会清空手机上的记录和照片。</p>
            <p>❌ 千万别换另一个 Apple ID 或取消勾选 Use automatic bundle ID，换了就覆盖不到原数据。</p>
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
        <h3 className="hand">收到新安装包（.ipa）怎么升级</h3>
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
            <h4>② 收到新的 .ipa 文件后（千万别卸载旧 App）</h4>
            <ol className="safety-guide-steps" role="list">
              <li>
                <strong>第 1 步</strong> 用数据线把 iPhone 连到 Mac，解锁后点「信任这台电脑」（保持手机里原来的果小橙不动）。
              </li>
              <li>
                <strong>第 2 步</strong> 打开 Mac 上的 <strong>Sideloadly</strong>，确认 <strong>iDevice</strong>{" "}
                选到你的 iPhone，在 <strong>Apple ID</strong> 填入和上次一模一样的账号。
              </li>
              <li>
                <strong>第 3 步</strong> 把收到的新 <strong>.ipa</strong> 拖进 Sideloadly 主框，确认{" "}
                <strong>Use automatic bundle ID</strong> 保持勾着，点 <strong>Start</strong>；如提示输入密码或双重认证验证码就按提示填写。
              </li>
              <li>
                <strong>第 4 步</strong> 等进度走到 <strong>Done</strong> 即覆盖成功。如果是第一次用 Sideloadly 新装后提示未受信任，去
                iPhone「设置 → 通用 → VPN与设备管理」信任你的 Apple ID，并在「隐私与安全性」打开「开发者模式」。
              </li>
            </ol>
          </div>
        </div>
      ) : null}
    </section>
  );
}

const codexHelpPrompt = "我在用 Mac 上的 Sideloadly 往插着数据线的 iPhone 安装或续签果小橙的 .ipa 安装包（千万别让我卸载手机里原来的 App），请结合 Sideloadly 和 iPhone 的信任或开发者模式设置，一步步帮我排查卡住的地方。";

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
      <p>遇到 Sideloadly 报错、找不到真机，或卡在信任/验证弹窗，打开 Mac 上的 Codex，把下面这段话发给它帮你看看。</p>
      <p className="safety-codex-prompt">{codexHelpPrompt}</p>
      <button type="button" className="safety-action-btn safety-codex-copy" onClick={copyPrompt}>
        复制给 Codex 帮忙
      </button>
      {manualCopy ? <p role="status">长按上面那段话，就能手动选中并复制。</p> : null}
    </section>
  );
}

function OrangeTips() {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="safety-block safety-guide" aria-label="🍊tips 使用小贴士">
      <button
        type="button"
        className="safety-guide-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <h3 className="hand">🍊tips</h3>
        <span aria-hidden="true" className={`safety-guide-chevron ${expanded ? "open" : ""}`}>
          ⌄
        </span>
      </button>
      {expanded ? (
        <div className="safety-guide-body">
          <div className="safety-guide-item">
            <h4>列表与详情</h4>
            <p>
              想吃、吃过、跳舞和时间线列表里的每一行，都可以<strong>向左滑</strong>呼出删除；点开吃过或跳舞记录，还能看大图、修改内容，或点地址旁的小定位跳转到地图。
            </p>
          </div>
          <div className="safety-guide-item">
            <h4>记一顿 &amp; 想吃清单</h4>
            <p>
              在高德或大众点评复制店名或分享口令后，点表单里的<strong>「粘贴高德/点评」</strong>或直接粘贴进输入框，会自动认出城市和地址；想吃清单点右侧的完成钮，可以直接转成「吃过」。
            </p>
          </div>
          <div className="safety-guide-item">
            <h4>地图 &amp; 每日一卡</h4>
            <p>
              地图支持双指捏合放大和拖动，点省份圆点或芯片可以单独查看那个省；首页抽到的今日卡会自动收进卡片盒，点「记一笔 → 心情」或翻开卡片都能补充标签和一句话。
            </p>
          </div>
          <div className="safety-guide-item">
            <h4>舞蹈历 &amp; 小猫彩蛋</h4>
            <p>
              舞蹈历展开后点任意一天格子，能提示当天的练舞时长；页面里出现的手绘小猫都能戳一戳，每只都有不同的小台词。
            </p>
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
            <OrangeTips />
          </>
        )}
      </div>
    </div>
  );
}
