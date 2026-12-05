import { greeting, headerDateText } from "./appTypes";
import type { SafetyStatus } from "./rpc";

import heroGirl from "./assets/hero-girl.webp";
import sunImg from "./assets/sun.png";

export function HomeHeader({
  now,
  haptics,
  toggleHaptics,
  safetyStatus,
  openSafety,
  openSearch,
  bannerDismissed,
  setBannerDismissed,
}: {
  now: Date;
  haptics: boolean;
  toggleHaptics: () => void;
  safetyStatus?: SafetyStatus;
  openSafety: () => void;
  openSearch: () => void;
  bannerDismissed: boolean;
  setBannerDismissed: (v: boolean) => void;
}) {
  const needsAttention = Boolean(
    safetyStatus && (safetyStatus.signDaysLeft <= 2 || safetyStatus.shouldRemindBackup),
  );
  const showBanner = needsAttention && !bannerDismissed;

  return (
    <>
      <header className="top">
        <div className="top-meta">
          <div className="date">{headerDateText(now)}</div>
          <div className="top-meta-actions">
            <button
              className="guard-btn"
              type="button"
              aria-label={needsAttention ? "守护（有提醒）" : "守护"}
              onClick={openSafety}
            >
              守护
              {needsAttention ? <span className="guard-dot" aria-hidden="true" /> : null}
            </button>
            <button className="search-trigger-btn" type="button" aria-label="搜索" onClick={openSearch}>
              🔍 搜索
            </button>
            <button className="haptic-switch" type="button" role="switch" aria-label="触感反馈" aria-checked={haptics} onClick={toggleHaptics}>
              <span aria-hidden="true" className="haptic-switch-dot" />触感 <span aria-hidden="true">{haptics ? "开" : "关"}</span>
            </button>
          </div>
        </div>
        <h1 className="site-name hand">果小橙</h1>
        <p className="greeting hand">{greeting(now)}</p>
        <img className="sun-doodle blend" src={sunImg} alt="" />
        <img className="hero-girl blend" src={heroGirl} alt="抱着大橙子的小姐姐" />
      </header>

      {showBanner ? (
        <div className="safety-banner" role="status">
          <span className="safety-banner-text">
            {safetyStatus!.signDaysLeft <= 2
              ? safetyStatus!.signDaysLeft <= 0
                ? "签名已到期，请用 Sideloadly 覆盖续签"
                : `签名剩 ${safetyStatus!.signDaysLeft} 天，请用 Sideloadly 覆盖续签`
              : safetyStatus!.backupRemindReason || "建议备份一下啦"}
          </span>
          <button type="button" className="safety-banner-go" onClick={openSafety}>
            去看看
          </button>
          <button type="button" className="safety-banner-close" aria-label="收起提醒" onClick={() => setBannerDismissed(true)}>
            ×
          </button>
        </div>
      ) : null}
    </>
  );
}
