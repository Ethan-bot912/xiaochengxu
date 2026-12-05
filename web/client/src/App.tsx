import { createContext, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiRequest, type ApiResponse } from "./api";
import { canAutoCloseCard, needsRedrawConfirmation } from "./card-draft";
import { PlaceLookupSheet, type MapPlace } from "./PlaceLookupSheet";
import { FormSheet, LocationFields, useFormPlace } from "./LocationFields";
import { useLayerFocus } from "./useLayerFocus";
import { ZoomableMap } from "./ZoomableMap";
import { LitRouteCard } from "./LitRouteCard";
import { SwipeRow } from "./SwipeRow";
import { normalizeCity as normCity } from "./places";
import { playNativeHaptic, type HapticStyle, getSafetyStatus, type SafetyStatus } from "./rpc";
import { SafetySheet, SignExpiryModal } from "./SafetySheet";
import { HapticContext } from "./haptic";
import { CatSticker } from "./CatSticker";
import {
  SearchSheet,
  DanceDetailSheet,
  PhotoLightbox,
  TimelineCardModal,
  type TimelinePreviewEntry,
  type SearchShop,
  type SearchWish,
  type SearchDance,
  type SearchCard,
  type SearchMood,
} from "./DetailViews";
import {
  CARD_POOL,
  CARD_TAGS,
  CATS,
  CAT_MAP,
  CITY_PROV,
  DANCE_DURATIONS,
  DANCE_STYLES,
  danceStyleImg,
  DOODLES,
  DOW_NAMES,
  filterFoodCats,
  GD_CITY_ORDER,
  MOOD_FACES,
  MOOD_EMOTICONS,
  MUNICIPALITY_NAMES,
  PROVINCES,
  PROV_CITY_POS,
  PROV_MAP,
  type ProvInfo,
} from "./data";

import heroGirl from "./assets/hero-girl.webp";
import girlHeadOrange from "./assets/girl-head-orange.webp";
import girlCatOrange from "./assets/girl-cat-orange.webp";
import girlDanceOrange from "./assets/girl-dance-orange.webp";
import sunImg from "./assets/sun.png";
import boxImg from "./assets/box.webp";
import catPartner from "./assets/cat-partner.webp";
import catNap from "./assets/cat-nap.webp";
import catPeek from "./assets/cat-peek.webp";
import catStretch from "./assets/cat-stretch.webp";
import catOrange from "./assets/cat-orange.webp";
import catWalk from "./assets/cat-walk.webp";
import girlMap from "./assets/girl-map.webp";
import mapChina from "./assets/map-china.webp";
import pinLit from "./assets/pin-lit.webp";
import cardBack from "./assets/card-back.webp";
import tlHero from "./assets/tl-hero.webp";
import tlEmpty from "./assets/tl-empty.webp";
import tlEnv from "./assets/tl-env.webp";
import musicNote from "./assets/music-note.webp";
import orangeWhole from "./assets/orange-whole.webp";
import orangeFlag from "./assets/orange-flag.webp";
import wishPin from "./assets/wish-pin.webp";
import quickFood from "./assets/quick-food.webp";
import quickMood from "./assets/quick-mood.webp";
import bgPicnic from "./assets/bg-picnic.webp";
import bgReading from "./assets/bg-reading.webp";
import bgSea from "./assets/bg-sea.webp";
import bgBwcat from "./assets/bg-bwcat.webp";
import bgSlice from "./assets/bg-slice.webp";
import navHome from "./assets/nav-home.png";
import navMap from "./assets/nav-map.png";
import navTimeline from "./assets/nav-timeline.png";
import navDance from "./assets/nav-dance.png";

type State = ApiResponse<typeof api, "getState">;
type Shop = State["shops"][number];
type Wish = State["wishlist"][number];
type Card = State["cards"][number];
type TodayDraw = NonNullable<State["todayDraw"]>;
type Dance = State["dances"][number];
type Mood = State["moods"][number];
type MapRequest = ApiRequest<typeof api, "openExternalMap">;
const MapPlaceContext = createContext<((place: MapPlace) => void) | null>(null);
const HAPTIC_PREF = "xcx.haptics";

function loadHapticPreference() {
  try {
    return localStorage.getItem(HAPTIC_PREF) !== "off";
  } catch (error) {
    console.warn("触感偏好读取失败", error);
    return true;
  }
}

function scrollToPageTop() {
  document.querySelector("[data-generated-space-root]")?.scrollTo({ top: 0, behavior: "instant" });
}

type Tab = "home" | "map" | "timeline" | "dance";
type Sheet =
  | { kind: "shop"; title: string; hint: string; wish?: Wish; name?: string; city?: string; prov?: string; note?: string; editShop?: Shop }
  | { kind: "wish"; editWish?: Wish }
  | { kind: "dance"; editDance?: Dance }
  | { kind: "mood"; editMood?: Mood };

// ---------- 日期工具（本地日期字符串 YYYY-MM-DD） ----------
function p2(n: number) {
  return String(n).padStart(2, "0");
}
export function isoOf(d: Date) {
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}
function todayIso() {
  return isoOf(new Date());
}
function parseIso(iso: string) {
  const [y = 1970, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function fmtMD(iso: string) {
  const dt = parseIso(iso);
  return `${dt.getMonth() + 1} 月 ${dt.getDate()} 日`;
}
/** 卡面日期：M 月 D 日 · 周X（原版 cardDateText 的格式） */
function cardDateText(iso: string) {
  const dt = parseIso(iso);
  return `${dt.getMonth() + 1} 月 ${dt.getDate()} 日 · 周${DOW_NAMES[dt.getDay()]}`;
}
/** 首页顶部日期：M 月 D 日 · 星期X */
function headerDateText(d: Date) {
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${DOW_NAMES[d.getDay()]}`;
}
function greeting(d: Date) {
  const h = d.getHours();
  if (h < 5) return "夜深啦，今天也慢慢来～";
  if (h < 9) return "早上好呀，今天也慢慢来～";
  if (h < 12) return "上午好呀，今天也慢慢来～";
  if (h < 14) return "中午好呀，今天也慢慢来～";
  if (h < 18) return "下午好呀，今天也慢慢来～";
  return "晚上好呀，今天也慢慢来～";
}
function levelOf(minutes: number) {
  if (minutes <= 0) return 0;
  if (minutes <= 30) return 1;
  if (minutes <= 60) return 2;
  if (minutes <= 90) return 3;
  return 4;
}
const LEVEL_TEXT = ["没跳", "跳了 30 分", "跳了 1 小时", "跳了 1.5 小时", "跳了 2 小时"];
const SCALE_TEXT = ["0", "30分", "1小时", "1.5小时", "2小时+"];
const SCALE_BG = ["#f6ead2", "#fbdcae", "#f8bd76", "#ff8b35", "#e56f1f"];
function durText(minutes: number) {
  if (minutes < 60) return `${minutes} 分钟`;
  const h = minutes / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)} 小时`;
}
function mondayOf(d: Date) {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (r.getDay() + 6) % 7;
  r.setDate(r.getDate() - dow);
  return r;
}
function buildWeeks(dances: Dance[], weekCount: number, endingAt = new Date()) {
  const byDate = new Map<string, number>();
  for (const d of dances) byDate.set(d.date, (byDate.get(d.date) ?? 0) + d.minutes);
  const cur = mondayOf(endingAt);
  const weeks: { start: string; days: number[] }[] = [];
  for (let w = weekCount - 1; w >= 0; w--) {
    const start = new Date(cur);
    start.setDate(start.getDate() - w * 7);
    const days: number[] = [];
    for (let i = 0; i < 7; i++) {
      const day = new Date(start);
      day.setDate(day.getDate() + i);
      days.push(byDate.get(isoOf(day)) ?? 0);
    }
    weeks.push({ start: isoOf(start), days });
  }
  return weeks;
}
function cityOf(place: { city: string; prov: string }) {
  return place.city ? MUNICIPALITY_NAMES[place.prov] ?? normCity(place.city) : "";
}

// ---------- 小组件 ----------
function MapPin({ query, city, address }: MapPlace) {
  const open = useContext(MapPlaceContext)!;
  return (
    <button
      type="button"
      className="row-icon-btn place-pin"
      aria-label="打开地图"
      aria-haspopup="dialog"
      onClick={(e) => {
        e.stopPropagation();
        open({ query: query.trim(), city: city?.trim(), address: address?.trim() });
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M19 10c0 5-7 10-7 10S5 15 5 10a7 7 0 1 1 14 0Z" />
        <circle cx="12" cy="10" r="2.4" />
      </svg>
    </button>
  );
}

function SeedTag() {
  return <span className="seed-tag">示例</span>;
}

function Stars({ n }: { n: number }) {
  return (
    <>
      {Array.from({ length: 5 }, (_, i) =>
        i < n ? (
          <span key={i}>★</span>
        ) : (
          <span key={i} className="off">
            ★
          </span>
        ),
      )}
    </>
  );
}

function SecHead({
  title,
  note,
  onClick,
}: {
  title: string;
  note?: string;
  onClick?: () => void;
}) {
  return (
    <div className="sec-head" onClick={onClick}>
      <span className="sec-title hand">{title}</span>
      {note ? <span className="sec-note">{note}</span> : null}
    </div>
  );
}

// ---------- 舞蹈热力图（原版双轴日历式） ----------
function HeatGrid({
  weeks,
  withNums,
  onPick,
  focusIso,
}: {
  weeks: { start: string; days: number[] }[];
  withNums: boolean;
  onPick?: (iso: string, minutes: number) => void;
  focusIso?: string | null;
}) {
  return (
    <span className="heat-wrap" role="grid" aria-label="跳舞热力图">
      <span />
      {["一", "二", "三", "四", "五", "六", "日"].map((d) => (
        <span key={d} className="heat-dow">
          周{d}
        </span>
      ))}
      {weeks.map((w) => {
        const start = parseIso(w.start);
        return [
          <span key={`l-${w.start}`} className="heat-wlabel">
            {start.getMonth() + 1}.{start.getDate()}
          </span>,
          ...w.days.map((minutes, i) => {
            const day = new Date(start);
            day.setDate(day.getDate() + i);
            const iso = isoOf(day);
            const lv = levelOf(minutes);
            const info = `${day.getMonth() + 1} 月 ${day.getDate()} 日 周${["一", "二", "三", "四", "五", "六", "日"][i]} · ${LEVEL_TEXT[lv]}`;
            const cls = `heat-cell${lv ? ` l${lv}` : ""}${focusIso === iso ? " tl-focus" : ""}`;
            const num = withNums ? <span className="cell-num">{day.getDate()}</span> : null;
            return onPick ? (
              <button
                key={iso}
                type="button"
                className={cls}
                aria-label={info}
                onClick={(e) => { e.stopPropagation(); onPick(iso, minutes); }}
              >
                {num}
              </button>
            ) : (
              <span key={iso} className={cls} role="img" aria-label={info}>
                {num}
              </span>
            );
          }),
        ];
      })}
    </span>
  );
}

function HeatScale() {
  return (
    <span className="heat-scale">
      <span className="sc-lab">少</span>
      {SCALE_TEXT.map((t, i) => (
        <span key={t} className="sc-item">
          <i style={{ background: SCALE_BG[i] }} />
          <span>{t}</span>
        </span>
      ))}
      <span className="sc-lab">多</span>
    </span>
  );
}

/** 舞蹈记录条（原版 .dance-rec）：日期时间加粗，时长舞种在副行，长地址默认折叠 */
function EditAct({ label, onEdit }: { label: string; onEdit: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      className="row-icon-btn edit-act"
      onClick={(e) => {
        e.stopPropagation();
        onEdit();
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16.5 4.5 19 7l-9.5 9.5L6 17l.5-3.5z" />
        <path d="M5 20h14" />
      </svg>
    </button>
  );
}

const DANCE_SWIPE_WIDTH = 84;

function DanceRecLine({ d, seedTag, onDelete, onEdit, onOpenDetail }: { d: Dance; seedTag?: boolean; onDelete?: () => void; onEdit?: () => void; onOpenDetail?: (d: Dance) => void }) {
  const dt = parseIso(d.date);
  const [expanded, setExpanded] = useState(false);
  const [swipeOpen, setSwipeOpen] = useState(false);
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  const [armed, setArmed] = useState(false);
  const swipeRow = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ id: number; x: number; y: number; horizontal: boolean } | null>(null);
  const suppressClick = useRef(false);
  const closeSwipe = () => {
    setSwipeOpen(false);
    setArmed(false);
  };
  useEffect(() => {
    if (!swipeOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (!swipeRow.current?.contains(event.target as Node)) closeSwipe();
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [swipeOpen]);

  const offset = dragOffset ?? (swipeOpen ? -DANCE_SWIPE_WIDTH : 0);
  const detail = [d.address, d.note].filter(Boolean).join(" · ");
  const photoCount = d.photoUrls?.length ?? 0;
  const handleActivate = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (onOpenDetail) {
      e.stopPropagation();
      onOpenDetail(d);
    } else if (detail) {
      e.stopPropagation();
      setExpanded((v) => !v);
    }
  };
  return (
    <div className="dance-rec">
      <div className="dance-rec-swipe" ref={swipeRow} onKeyDown={(event) => {
        if (!onDelete) return;
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          setSwipeOpen(true);
        } else if (event.key === "Escape" && swipeOpen) {
          closeSwipe();
        }
      }}>
        <div
          className={`dance-rec-track${dragOffset !== null ? " dragging" : ""}`}
          style={onDelete ? { transform: `translateX(${offset}px)` } : undefined}
          onPointerDown={(event) => {
            if (!onDelete || !event.isPrimary || event.button !== 0) return;
            suppressClick.current = false;
            pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, horizontal: false };
          }}
          onPointerMove={(event) => {
            const active = pointer.current;
            if (!active || active.id !== event.pointerId) return;
            const dx = event.clientX - active.x;
            const dy = event.clientY - active.y;
            if (!active.horizontal) {
              if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) pointer.current = null;
              if (Math.abs(dx) < 10 || Math.abs(dx) <= Math.abs(dy) * 1.3) return;
              active.horizontal = true;
              suppressClick.current = true;
              event.currentTarget.setPointerCapture(event.pointerId);
            }
            const start = swipeOpen ? -DANCE_SWIPE_WIDTH : 0;
            setDragOffset(Math.max(-DANCE_SWIPE_WIDTH, Math.min(0, start + dx)));
          }}
          onPointerUp={(event) => {
            const active = pointer.current;
            if (!active || active.id !== event.pointerId) return;
            pointer.current = null;
            if (!active.horizontal) return;
            const dx = event.clientX - active.x;
            if (swipeOpen && dx > 28) closeSwipe();
            else if (!swipeOpen && dx < -28) setSwipeOpen(true);
            setDragOffset(null);
          }}
          onLostPointerCapture={(event) => {
            if (event.target === event.currentTarget && pointer.current?.id === event.pointerId) {
              pointer.current = null;
              setDragOffset(null);
            }
          }}
          onPointerCancel={(event) => {
            if (pointer.current?.id === event.pointerId) {
              pointer.current = null;
              setDragOffset(null);
            }
          }}
          onClickCapture={(event) => {
            if (suppressClick.current && event.detail > 0) {
              event.stopPropagation();
              suppressClick.current = false;
            } else if (swipeOpen) {
              event.stopPropagation();
              closeSwipe();
            }
          }}
        >
          <div className="dr-head">
            <span className="dr-dot" />
            <button
              type="button"
              className="dr-title dr-title-btn"
              onClick={handleActivate}
            >
              {dt.getMonth() + 1} 月 {dt.getDate()} 日 周{DOW_NAMES[dt.getDay()]}
              {d.timeText ? ` · ${d.timeText}` : ""}
              {d.studio ? ` · ${d.studio}` : ""}
              {seedTag && d.isSeed ? <SeedTag /> : null}
            </button>
            {onEdit ? <div className="row-actions"><EditAct label="编辑这条跳舞记录" onEdit={onEdit} /></div> : null}
          </div>
          <button type="button" className="dr-tags dr-tags-btn" onClick={handleActivate}>
            跳了 {durText(d.minutes)}
            {d.style ? ` · ${d.style}` : ""}
            {d.city ? ` · ${d.city}` : ""}
            {photoCount > 0 ? ` · ${photoCount} 张照片` : ""}
          </button>
          {!onOpenDetail && detail ? (
            <div className={`dr-detail${expanded ? " expanded" : ""}`}>{detail}</div>
          ) : null}
        </div>
        {onDelete ? (
          <button
            type="button"
            className={`dance-swipe-del${armed ? " armed" : ""}`}
            inert={!swipeOpen || dragOffset !== null}
            aria-label={armed ? "确认删除这条跳舞记录" : "删除这条跳舞记录"}
            onClick={() => {
              if (armed) { closeSwipe(); onDelete(); }
              else setArmed(true);
            }}
          >
            {armed ? "确认删除" : "删除"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function MoodBackFace({ moodWord, date }: { moodWord: string; date: string }) {
  const face = MOOD_FACES.find((f) => f.word === moodWord);
  const line = face?.line ?? "把这一天，轻轻夹在这一页。";
  return (
    <div
      className="card-back-face hand"
      style={{ backgroundColor: face?.paper ?? "#fff5df" }}
    >
      <time className="cbf-stamp" dateTime={date}>{date.replaceAll("-", ".")}</time>
      <img className="cbf-mood" src={face?.img ?? orangeWhole} alt="" />
      <div className="cbf-word">{moodWord || "那天的心情"}</div>
      <div className="cbf-line">{line}</div>
      <div className="cbf-brand">Orange Days</div>
    </div>
  );
}

function MilestoneCelebration({ message, close }: { message: string; close: () => void }) {
  const card = useRef<HTMLElement>(null);
  const dismiss = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { dismiss.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const timer = window.setTimeout(close, 4500);
    const dismissOutside = (event: MouseEvent) => {
      if (!card.current?.contains(event.target as Node)) close();
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("click", dismissOutside, true);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("click", dismissOutside, true);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [message, close]);

  return (
    <div className="celebrate-layer">
      <aside className="celebrate" ref={card} role="dialog" aria-modal="true" aria-labelledby="milestone-title">
        <img className="celebrate-sticker" src={orangeFlag} alt="" />
        <div role="status">
          <h2 id="milestone-title" className="hand">{message}</h2>
          <p>这一顿的回忆，记在地图上啦。</p>
        </div>
        <button type="button" className="celebrate-close" ref={dismiss} onClick={close}>知道啦</button>
      </aside>
    </div>
  );
}

function BgArt({ tab }: { tab: Tab }) {
  return (
    <div className={`bg-art bg-${tab}`} aria-hidden="true">
      <img className="bg-picnic blend-x" src={bgPicnic} alt="" />
      <img className="bg-sun-big blend" src={sunImg} alt="" />
      <img className="bg-reading blend-x" src={bgReading} alt="" />
      <img className="bg-sea blend-x" src={bgSea} alt="" />
      <img className="bg-bwcat" src={bgBwcat} alt="" />
      <img className="bg-slice-big blend" src={bgSlice} alt="" />
      <img className="bg-orange-big" src={orangeWhole} alt="" />
      <img className="bg-cloud" src={DOODLES[2]} alt="" />
      <img className="bg-leaf" src={DOODLES[0]} alt="" />
      <img className="bg-moon" src={DOODLES[3]} alt="" />
      <img className="bg-slice-doodle" src={DOODLES[1]} alt="" />
    </div>
  );
}

// ---------- App 壳 ----------
export function App() {
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("home");
  const [haptics, setHaptics] = useState(loadHapticPreference);
  const hapticsRef = useRef(haptics);
  const haptic = useCallback((style: HapticStyle) => {
    if (hapticsRef.current) playNativeHaptic(style);
  }, []);
  const toggleHaptics = () => {
    const enabled = !hapticsRef.current;
    hapticsRef.current = enabled;
    setHaptics(enabled);
    try {
      localStorage.setItem(HAPTIC_PREF, enabled ? "on" : "off");
    } catch (error) {
      console.warn("触感偏好保存失败", error);
    }
    if (enabled) haptic("light");
  };
  const [sheet, setSheet] = useState<(Sheet & { token: number }) | null>(null);
  const [viewerCard, setViewerCard] = useState<Card | null>(null);
  const [mapPlace, setMapPlace] = useState<MapPlace | null>(null);
  const [toast, setToast] = useState<{ message: string; fallback?: MapRequest } | null>(null);
  const [celebrate, setCelebrate] = useState<string | null>(null);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [focusShopId, setFocusShopId] = useState<number | null>(null);
  const [detailDance, setDetailDance] = useState<Dance | null>(null);
  const [timelinePreview, setTimelinePreview] = useState<TimelinePreviewEntry | null>(null);
  const [lightbox, setLightbox] = useState<{ urls: string[]; index: number; title?: string } | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const safetyStatus = useQuery({ queryKey: ["safetyStatus"], queryFn: getSafetyStatus });
  const [signAlertDismissed, setSignAlertDismissed] = useState(false);
  const [safetyInitialExpandGuide, setSafetyInitialExpandGuide] = useState(false);
  const otherModalOpen = Boolean(
    sheet || viewerCard || mapPlace || celebrate || safetyOpen || searchOpen || detailDance || timelinePreview || lightbox,
  );
  const signDaysLeft = safetyStatus.data?.signDaysLeft;
  const showSignExpiryModal =
    !otherModalOpen && !signAlertDismissed && signDaysLeft != null && signDaysLeft <= 2;
  const modalOpen = otherModalOpen || showSignExpiryModal;
  const backgroundFocus = useRef<HTMLElement | null>(null);
  const wasModalOpen = useRef(false);
  const rememberBackgroundFocus = (event: FocusEvent<HTMLElement>) => {
    if (event.target instanceof HTMLElement) backgroundFocus.current = event.target;
  };
  useLayoutEffect(() => {
    if (wasModalOpen.current && !modalOpen) backgroundFocus.current?.focus({ preventScroll: true });
    wasModalOpen.current = modalOpen;
  }, [modalOpen]);
  const [mapProv, setMapProv] = useState<string>("guangdong");
  const [mapCity, setMapCity] = useState<string>("全部");
  const toastTimer = useRef<number | null>(null);
  const dismissCelebrate = useCallback(() => setCelebrate(null), []);
  const sheetToken = useRef(0);
  const sheetDirtyRef = useRef(false);
  const activeSheetToken = sheet?.token;
  const markSheetDirty = useCallback((d: boolean) => {
    if (sheetToken.current === activeSheetToken) sheetDirtyRef.current = d;
  }, [activeSheetToken]);

  // ---------- 搜索结果跳转 ----------
  const pickSearchShop = (id: number) => {
    const s = state.data?.shops.find((x) => x.id === id);
    setSearchOpen(false);
    if (!s) return;
    setMapProv(s.prov);
    setMapCity(cityOf(s) || "全部");
    setFocusShopId(id);
    goTab("map", true);
  };
  const pickSearchWish = (id: number) => {
    const w = state.data?.wishlist.find((x) => x.id === id);
    setSearchOpen(false);
    if (!w) return;
    openSheet({ kind: "wish", editWish: w });
  };
  const pickSearchDance = (id: number) => {
    const d = state.data?.dances.find((x) => x.id === id);
    setSearchOpen(false);
    if (!d) return;
    setDetailDance(d);
  };
  const pickSearchCard = (id: number) => {
    const c = state.data?.cards.find((x) => x.id === id);
    setSearchOpen(false);
    if (!c) return;
    setViewerCard(c);
  };
  const pickSearchMood = (id: number) => {
    const m = state.data?.moods.find((x) => x.id === id);
    setSearchOpen(false);
    if (!m) return;
    openSheet({ kind: "mood", editMood: m });
  };
  const openSheet = (s: Sheet) => {
    haptic("light");
    sheetDirtyRef.current = false;
    setSheet({ ...s, token: ++sheetToken.current });
  };
  const finishSheet = (token: number) => {
    if (sheetToken.current !== token) return;
    sheetToken.current++;
    sheetDirtyRef.current = false;
    setSheet(null);
  };
  const requestCloseSheet = () => {
    if (!sheet || sheetToken.current !== sheet.token) return;
    if (sheetDirtyRef.current && !window.confirm("还没存的内容会丢掉，确定要关闭吗？")) return;
    finishSheet(sheet.token);
  };
  const showToast = (message: string, fallback?: MapRequest) => {
    setCelebrate(null);
    setToast({ message, fallback });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), fallback ? 6500 : 2200);
  };
  const showMapMenu = (place: MapPlace) => {
    if (!place.query && !place.city && !place.address) {
      showToast("先填写地点呀");
      return;
    }
    setToast(null);
    setMapPlace(place);
  };
  const openMap = async (request: MapRequest) => {
    if (!request.query && !request.city && !request.address) {
      setMapPlace(null);
      showToast("先填写地点呀");
      return;
    }
    setMapPlace(null);
    setToast(null);
    try {
      const result = await api.openExternalMap(request.query || request.city ? request : { ...request, query: request.address ?? "" });
      if (!result.opened) {
        showToast(result.message ?? "地图没打开，再试一次呀",
          result.fallbackUrl ? { ...request, app: "apple" } : undefined);
      }
    } catch {
      showToast("地图没打开，再试一次呀");
    }
  };
  const showCelebrate = (msg: string) => {
    setToast(null);
    setCelebrate(msg);
  };

  // 修复已知问题#6：首次启动数据库严格为空，iOS 层首开不自动调用
  // importSeed。该 action 仍保留在后端供手动调试触发，但 UI 层不再
  // 调用它（也不再因为 seeded===false 永远显示加载态）。

  const data = state.data;
  const provInfo = (key: string): ProvInfo => {
    const base = PROV_MAP.get(key);
    if (base) return base;
    const custom = data?.customProvs.find((p) => p.key === key);
    if (custom) return { ...custom, x: NaN, y: NaN };
    return { key, short: key, full: key, x: NaN, y: NaN };
  };

  const goTab = (t: Tab, silent?: boolean) => {
    if (t !== tab) haptic("selection");
    if (t === tab) scrollToPageTop();
    setTab(t);
    if (silent) return;
    if (t === "dance") showToast("跳舞的日子，都收在这儿啦");
    else if (t === "map") showToast("走到哪，吃到哪");
    else if (t === "timeline") showToast("日子都在这条河里啦");
    else showToast("回来啦，这是首页");
  };

  useLayoutEffect(scrollToPageTop, [tab]);

  const tabs: { key: Tab; label: string; img: string }[] = [
    { key: "home", label: "首页", img: navHome },
    { key: "map", label: "地图", img: navMap },
    { key: "dance", label: "舞蹈历", img: navDance },
    { key: "timeline", label: "时间线", img: navTimeline },
  ];

  return (
    <HapticContext.Provider value={haptic}>
    <MapPlaceContext.Provider value={showMapMenu}>
      <div className="page" inert={modalOpen} onFocus={rememberBackgroundFocus}>
        <BgArt tab={tab} />
        {state.isPending ? (
          <div className="state-box">
            <img src={orangeWhole} alt="" />
            <p>晓橙序正在打开…</p>
          </div>
        ) : state.isError || !data ? (
          <div className="state-box">
            <img src={orangeWhole} alt="" />
            <p>没打开成功，网络好像不太顺。</p>
            <button type="button" className="state-retry" onClick={() => state.refetch()}>
              再试一次
            </button>
          </div>
        ) : tab === "home" ? (
          <HomeView
            data={data}
            haptics={haptics}
            toggleHaptics={toggleHaptics}
            openSheet={openSheet}
            openCard={setViewerCard}
            showToast={showToast}
            safetyStatus={safetyStatus.data}
            openSafety={() => setSafetyOpen(true)}
            openSearch={() => setSearchOpen(true)}
            goMap={(prov, city) => {
              setMapProv(prov);
              setMapCity(city ?? "全部");
              goTab("map");
            }}
            goDance={() => goTab("dance")}
            bannerDismissed={bannerDismissed}
            setBannerDismissed={setBannerDismissed}
          />
        ) : tab === "map" ? (
          <MapView
            data={data}
            provInfo={provInfo}
            selectedProv={mapProv}
            setSelectedProv={setMapProv}
            selectedCity={mapCity}
            setSelectedCity={setMapCity}
            openSheet={openSheet}
            showToast={showToast}
            focusShopId={focusShopId}
            onClearFocus={() => setFocusShopId(null)}
            onOpenPhoto={(urls, index, title) => setLightbox({ urls, index, title })}
          />
        ) : tab === "timeline" ? (
          <TimelineView
            data={data}
            onPreviewEntry={setTimelinePreview}
            openSheet={openSheet}
            showToast={showToast}
          />
        ) : (
          <DanceView
            data={data}
            openSheet={openSheet}
            showToast={showToast}
            onOpenDance={(d) => setDetailDance(d)}
          />
        )}
      </div>

      <div className="top-safe-shade" aria-hidden="true" />
      <nav className="tabbar" aria-label="主导航" inert={modalOpen} onFocus={rememberBackgroundFocus}>
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-label={t.label}
            aria-current={tab === t.key ? "page" : undefined}
            className={`tab${tab === t.key ? " active" : ""}`}
            onClick={() => goTab(t.key)}
          >
            <img src={t.img} alt="" />
            {t.label}
          </button>
        ))}
      </nav>

      {sheet ? (
        <>
          <div className="scrim" onClick={requestCloseSheet} aria-hidden="true" />
          <FormSheet
            key={sheet.token}
            close={requestCloseSheet}
            covered={Boolean(viewerCard || mapPlace || celebrate || searchOpen || detailDance || timelinePreview || lightbox)}
          >
            {sheet.kind === "shop" ? (
              <ShopForm
                data={data!}
                title={sheet.title}
                hint={sheet.hint}
                wish={sheet.wish}
                initName={sheet.name}
                initCity={sheet.city}
                initProv={sheet.prov}
                initNote={sheet.note}
                editShop={sheet.editShop}
                onSaved={() => finishSheet(sheet.token)}
                setDirty={markSheetDirty}
                showToast={showToast}
                showCelebrate={showCelebrate}
              />
            ) : sheet.kind === "wish" ? (
              <WishForm editWish={sheet.editWish} onSaved={() => finishSheet(sheet.token)} setDirty={markSheetDirty} showToast={showToast} />
            ) : sheet.kind === "dance" ? (
              <DanceForm editDance={sheet.editDance} onSaved={() => finishSheet(sheet.token)} setDirty={markSheetDirty} showToast={showToast} />
            ) : (
              <MoodForm editMood={sheet.editMood} onSaved={() => finishSheet(sheet.token)} setDirty={markSheetDirty} showToast={showToast} />
            )}
          </FormSheet>
        </>
      ) : null}

      {viewerCard ? (
        <CardViewer
          card={viewerCard}
          close={() => setViewerCard(null)}
          showToast={showToast}
          covered={Boolean(mapPlace || celebrate || searchOpen || detailDance || timelinePreview || lightbox)}
        />
      ) : null}

      {toast ? (
        <div className="toast">
          <span role="status">{toast.message}</span>
          {toast.fallback ? (
            <button type="button" inert={modalOpen} onClick={() => void openMap(toast.fallback!)}>
              打开苹果地图
            </button>
          ) : null}
        </div>
      ) : null}
      {mapPlace ? (
        <PlaceLookupSheet place={mapPlace} close={() => setMapPlace(null)} open={(request) => void openMap(request)} />
      ) : null}
      {celebrate ? <MilestoneCelebration message={celebrate} close={dismissCelebrate} /> : null}
      {safetyOpen ? (
        <>
          <div className="scrim" onClick={() => setSafetyOpen(false)} aria-hidden="true" />
          <SafetySheet
            close={() => {
              setSafetyOpen(false);
              setSafetyInitialExpandGuide(false);
            }}
            covered={Boolean(viewerCard || mapPlace || celebrate || searchOpen || detailDance || timelinePreview || lightbox)}
            showToast={showToast}
            initialExpandGuide={safetyInitialExpandGuide}
          />
        </>
      ) : null}
      {showSignExpiryModal && safetyStatus.data ? (
        <>
          <div className="scrim" onClick={() => setSignAlertDismissed(true)} aria-hidden="true" />
          <SignExpiryModal
            status={safetyStatus.data}
            covered={false}
            onGoGuide={() => {
              setSafetyInitialExpandGuide(true);
              setSignAlertDismissed(true);
              setSafetyOpen(true);
            }}
            onDismiss={() => setSignAlertDismissed(true)}
          />
        </>
      ) : null}
      {searchOpen ? (
        <>
          <div className="scrim" onClick={() => setSearchOpen(false)} aria-hidden="true" />
          <SearchSheet
            shops={(state.data?.shops ?? []).map((s): SearchShop => ({
              id: s.id,
              name: s.name,
              city: s.city,
              address: s.address,
              dishes: s.dishes,
              photoUrls: s.photoUrls,
            }))}
            wishlist={(state.data?.wishlist ?? []).map((w): SearchWish => ({
              id: w.id,
              name: w.name,
              city: w.city,
              address: w.address,
              note: w.note,
            }))}
            dances={(state.data?.dances ?? []).map((d): SearchDance => ({
              id: d.id,
              studio: d.studio,
              date: d.date,
              city: d.city,
              address: d.address,
              style: d.style,
              note: d.note,
              photoUrls: d.photoUrls,
            }))}
            cards={(state.data?.cards ?? []).map((c): SearchCard => ({
              id: c.id,
              name: c.name,
              tags: c.tags,
            }))}
            moods={(state.data?.moods ?? []).map((m): SearchMood => ({ id: m.id, word: m.word, note: m.note }))}
            close={() => setSearchOpen(false)}
            covered={Boolean(viewerCard || mapPlace || celebrate || detailDance || timelinePreview || lightbox)}
            onPickShop={pickSearchShop}
            onPickWish={pickSearchWish}
            onPickDance={pickSearchDance}
            onPickCard={pickSearchCard}
            onPickMood={pickSearchMood}
          />
        </>
      ) : null}
      {detailDance ? (
        <>
          <div className="scrim" onClick={() => setDetailDance(null)} aria-hidden="true" />
          <DanceDetailSheet
            dance={detailDance}
            close={() => setDetailDance(null)}
            covered={Boolean(viewerCard || mapPlace || celebrate || timelinePreview || lightbox)}
            onOpenPhoto={(urls, index) => setLightbox({ urls, index })}
            onEdit={() => {
              const d = detailDance;
              setDetailDance(null);
              openSheet({ kind: "dance", editDance: d });
            }}
            onDelete={() => {
              const id = detailDance.id;
              setDetailDance(null);
              void api.deleteDance({ id }).then(() => {
                queryClient.invalidateQueries({ queryKey: ["state"] });
                showToast("删掉啦");
              });
            }}
            onOpenMap={(place) => setMapPlace(place)}
          />
        </>
      ) : null}
      {timelinePreview ? (
        <>
          <div className="scrim" onClick={() => setTimelinePreview(null)} aria-hidden="true" />
          <TimelineCardModal
            entry={timelinePreview}
            covered={Boolean(lightbox)}
            close={() => setTimelinePreview(null)}
            onOpenPhoto={(urls, index, title) => setLightbox({ urls, index, title })}
          />
        </>
      ) : null}
      {lightbox ? (
        <PhotoLightbox
          urls={lightbox.urls}
          initialIndex={lightbox.index}
          title={lightbox.title}
          close={() => setLightbox(null)}
          covered={false}
        />
      ) : null}
    </MapPlaceContext.Provider>
    </HapticContext.Provider>
  );
}

// ---------- 首页 ----------
function HomeView({
  data,
  haptics,
  toggleHaptics,
  openSheet,
  openCard,
  showToast,
  safetyStatus,
  openSafety,
  openSearch,
  goMap,
  goDance,
  bannerDismissed,
  setBannerDismissed,
}: {
  data: State;
  haptics: boolean;
  toggleHaptics: () => void;
  openSheet: (s: Sheet) => void;
  openCard: (c: Card) => void;
  showToast: (m: string) => void;
  safetyStatus?: SafetyStatus;
  openSafety: () => void;
  openSearch: () => void;
  goMap: (prov: string, city?: string) => void;
  goDance: () => void;
  bannerDismissed: boolean;
  setBannerDismissed: (v: boolean) => void;
}) {
  const haptic = useContext(HapticContext);
  const queryClient = useQueryClient();
  const now = new Date();
  const [wishExpanded, setWishExpanded] = useState(false);
  const visibleWishlist = wishExpanded ? data.wishlist : data.wishlist.slice(0, 3);
  const todayMood = data.moods.find((m) => m.date === todayIso());
  const todayMoodFace = todayMood ? MOOD_FACES.find((f) => f.word === todayMood.word) : undefined;
  // 修复已知问题#2：首页「现在的心情」只作用于抽卡，与「心情」记录
  // （data.moods，来自「记一笔-心情」）完全独立。这里的初始值只是
  // 兜个底——如果今天已经在「记一笔-心情」里写过一句，顺手把对应的
  // 表情也点亮，但选择本身不会再写回 moods 表。
  const [pickedMood, setPickedMood] = useState(todayMoodFace ?? null);
  const [shake, setShake] = useState(0);
  const [draw, setDraw] = useState<{ card: TodayDraw; entry: number; repeated: boolean } | null>(null);
  const drawn = draw?.card;
  const savedCard = drawn && data.cards.find((card) =>
    card.iso === drawn.date && card.faceIndex === drawn.faceIndex && card.moodWord === drawn.moodWord,
  );
  const drawEntry = useRef(0);
  const drawZone = useRef<HTMLDivElement>(null);
  const idleTimer = useRef<number | undefined>(undefined);
  const keepInFlight = useRef(false);
  const [drawFlipped, setDrawFlipped] = useState(false);
  const [editedTags, setEditedTags] = useState<string[] | null>(null);
  const [customTags, setCustomTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState<string | null>(null);
  const savedTags = savedCard?.tags ?? [];
  const drawTags = editedTags ?? savedTags;
  const tagsChanged = drawTags.length !== savedTags.length || drawTags.some((tag) => !savedTags.includes(tag));
  const autoClose = canAutoCloseCard(Boolean(savedCard), tagsChanged, tagDraft);
  const needsManualKeep = !savedCard && !autoClose;
  const [keeping, setKeeping] = useState(false);
  const [boxOpen, setBoxOpen] = useState(false);
  const [boxBounce, setBoxBounce] = useState(0);
  const emoticons = pickedMood?.emoticons ?? MOOD_EMOTICONS;
  const [emoticonIndex, setEmoticonIndex] = useState(() => Math.floor(Math.random() * emoticons.length));
  const emoticon = emoticons[emoticonIndex];
  const poolRef = useRef(Math.floor(Math.random() * CARD_POOL.length));


  useEffect(() => {
    const cycle = window.setInterval(() => {
      setEmoticonIndex((index) => (index + 1) % emoticons.length);
    }, 3200);
    return () => window.clearInterval(cycle);
  }, [emoticons]);

  const collectMutation = useMutation({
    mutationFn: (args: Parameters<typeof api.collectCard>[0]) => api.collectCard(args),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
  });
  const drawTodayCardMutation = useMutation({
    mutationFn: (args: Parameters<typeof api.drawTodayCard>[0]) => api.drawTodayCard(args),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
  });
  const drawing = drawTodayCardMutation.isPending;
  const cardBusy = keeping || drawing;
  // 修复已知问题#2：点选小橙表情只影响本地 pickedMood 状态（决定抽卡时
  // 带哪种心情），不再调用 addMood——不会写入也不会覆盖「心情」记录。
  const pickMood = (f: (typeof MOOD_FACES)[number]) => {
    if (pickedMood?.word !== f.word) haptic("selection");
    setEmoticonIndex(Math.floor(Math.random() * f.emoticons.length));
    setPickedMood(f);
  };
  const deleteWishMutation = useMutation({
    mutationFn: (id: number) => api.deleteWish({ id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("从清单里拿掉啦");
    },
  });

  const cityCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of data.shops) {
      const city = cityOf(s);
      if (city) m.set(city, (m.get(city) ?? 0) + 1);
    }
    return m;
  }, [data.shops]);
  const litCityTotal = cityCount.size;
  // 响应里没有下发 createdAt，用自增 id 近似代替「越新越大」的排序依据
  // （shopRows 已按 date desc, id desc 取回；wishRows 按 id desc 取回）。
  const litShops = useMemo(
    () => data.shops.map((s) => ({ id: s.id, city: cityOf(s), prov: s.prov, createdAt: s.id })),
    [data.shops],
  );
  const litWishlist = useMemo(
    () =>
      data.wishlist.map((w) => ({
        id: w.id,
        city: cityOf({ city: w.city, prov: w.prov ?? "" }),
        prov: w.prov ?? "",
        createdAt: w.id,
      })),
    [data.wishlist],
  );
  const provOf = useCallback(
    (city: string, fallbackProv?: string) => fallbackProv || CITY_PROV[normCity(city)] || "guangdong",
    [],
  );
  const monthDances = useMemo(() => {
    const ym = todayIso().slice(0, 7);
    return data.dances.filter((d) => d.date.startsWith(ym));
  }, [data.dances]);
  const miniWeeks = useMemo(() => buildWeeks(data.dances, 8).slice(-5), [data.dances]);

  const revealCard = (card: TodayDraw, repeated: boolean) => {
    drawEntry.current += 1;
    setDraw({ card, repeated, entry: drawEntry.current });
    setDrawFlipped(false);
    if (drawn?.date !== card.date) {
      setEditedTags(null);
      setCustomTags([]);
      setTagDraft(null);
    }
  };

  const drawCard = () => {
    if (keepInFlight.current || drawing) return;
    const date = todayIso();
    const existing = data.todayDraw?.date === date ? data.todayDraw : drawn?.date === date ? drawn : null;
    if ((existing || pickedMood) && needsRedrawConfirmation(drawn?.date, date, tagsChanged, tagDraft) &&
        !window.confirm("上一张卡的标签还没存，确定放弃并抽今天的卡吗？")) return;
    if (existing) {
      haptic("medium");
      revealCard(existing, true);
      return;
    }
    if (!pickedMood) {
      haptic("warning");
      setShake((n) => n + 1);
      showToast("先挑一颗小橙呀");
      return;
    }
    poolRef.current =
      (poolRef.current + 1 + Math.floor(Math.random() * (CARD_POOL.length - 1))) % CARD_POOL.length;
    const face = CARD_POOL[poolRef.current];
    if (!face) return;
    const faceIndex = poolRef.current;
    haptic("medium");
    drawTodayCardMutation.mutate(
      { date, faceIndex, name: face.name, moodWord: pickedMood.word },
      {
        onSuccess: (res) => revealCard(res, res.alreadyDrawn),
        onError: () => showToast("没抽成，再试一次呀"),
      },
    );
  };

  const keepCard = async (mode: "save" | "idle" | "discard") => {
    if (!drawn || keepInFlight.current || drawing || (mode === "idle" && !autoClose)) return;
    const shouldSave = mode !== "discard" && (savedCard ? tagsChanged : mode === "save");
    keepInFlight.current = true;
    window.clearTimeout(idleTimer.current);
    setKeeping(true);
    const animation = new Promise<void>((resolve) => window.setTimeout(resolve, 680));
    try {
      if (shouldSave) {
        await collectMutation.mutateAsync({
          faceIndex: drawn.faceIndex,
          name: drawn.name,
          iso: drawn.date,
          tags: drawTags,
          moodWord: drawn.moodWord,
        });
      }
      await animation;
      if (!drawZone.current) return;
      setBoxBounce((n) => n + 1);
      setDraw(null);
      setEditedTags(null);
      setCustomTags([]);
      setTagDraft(null);
      if (savedCard && shouldSave) showToast("标签更新啦");
      if (!savedCard && shouldSave) {
        const count = queryClient.getQueryData<State>(["state"])?.cards.length;
        showToast(count && count % 10 === 0 ? `收好第 ${count} 张卡` : "收进盒子啦");
      }
    } catch {
      if (drawZone.current) showToast(savedCard ? "标签没更新，再试一次呀" : "没收进去，再试一次呀");
    } finally {
      keepInFlight.current = false;
      setKeeping(false);
    }
  };
  const keepIdleCard = useEffectEvent(() => { void keepCard("idle"); });
  useEffect(() => {
    if (!draw || !autoClose || cardBusy) return;
    idleTimer.current = window.setTimeout(keepIdleCard, 20_000);
    return () => window.clearTimeout(idleTimer.current);
  }, [draw, drawFlipped, editedTags, autoClose, cardBusy]);

  const selectTag = (tag: string) => {
    if (drawTags.includes(tag)) return true;
    if (drawTags.length >= 8) {
      showToast("一张卡最多选 8 个标签。");
      return false;
    }
    setEditedTags([...drawTags, tag]);
    return true;
  };
  const addCustomTag = () => {
    const tag = tagDraft?.trim().normalize("NFC");
    if (!tag || !selectTag(tag)) return;
    if (!CARD_TAGS.includes(tag) && !savedTags.includes(tag) && !customTags.includes(tag)) {
      setCustomTags([...customTags, tag]);
    }
    setTagDraft(null);
  };

  useEffect(() => {
    if (draw) drawZone.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [draw]);

  const flipDrawn = () => {
    if (keepInFlight.current || drawing) return;
    haptic("light");
    setDrawFlipped((v) => !v);
  };

  const needsAttention = Boolean(
    safetyStatus && (safetyStatus.signDaysLeft <= 2 || safetyStatus.shouldRemindBackup),
  );
  const showBanner = needsAttention && !bannerDismissed;

  return (
    <div className="home-view">
      {/* 顶部 */}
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

      {/* 快速记一笔 */}
      <section aria-label="快速记一笔" className="xc-section sec-quick">
        <SecHead title="记一笔" note="戳一下，三秒搞定" />
        <div className="quick">
          <button
            type="button"
            className="quick-btn main"
            aria-label="记一笔：吃一顿"
            onClick={() =>
              openSheet({ kind: "shop", title: "吃一顿", hint: "写下店名和城市，再选个品类。" })
            }
          >
            <img className="blend" src={quickFood} alt="" />
            <span>吃一顿</span>
          </button>
          <button
            type="button"
            className="quick-btn"
            aria-label="记一笔：跳舞"
            onClick={() => openSheet({ kind: "dance" })}
          >
            <img className="blend" src={musicNote} alt="" />
            <span>跳舞</span>
          </button>
          <button
            type="button"
            className="quick-btn"
            aria-label="记一笔：心情"
            onClick={() => openSheet({ kind: "mood" })}
          >
            <img className="blend" src={quickMood} alt="" />
            <span>心情</span>
          </button>
        </div>
      </section>

      {/* 心情 + 今日卡 */}
      <section aria-label="现在的心情" id="moodSection" className="xc-section sec-mood">
        <img className="section-art art-mood" src={girlHeadOrange} alt="" />
        <SecHead title="现在的心情" note="点一颗，抽一张今日卡" />
        <div className={`mood-tray${shake ? " shake" : ""}`} key={shake}>
          <div className="mood-row" role="group" aria-label="选今天的心情">
            {MOOD_FACES.map((f) => (
              <button
                key={f.word}
                type="button"
                className={`mood-btn${pickedMood?.word === f.word ? " picked" : ""}`}
                aria-label={`心情：${f.word}`}
                aria-pressed={pickedMood?.word === f.word}
                onClick={() => pickMood(f)}
              >
                <img src={f.img} alt="" />
              </button>
            ))}
          </div>
        </div>
        <p className="mood-word hand">
          <span role="status">{pickedMood ? <>今天是 <b>{pickedMood.word}</b> 的一颗小橙。</> : "今天，你是哪一颗小橙呀？"}</span>
          <span key={emoticon} className="mood-emoticon" aria-hidden="true">{emoticon}</span>
        </p>
        <button type="button" className="gen-btn" onClick={drawCard} disabled={cardBusy}>
          抽一张今日卡
        </button>

        {draw && drawn ? (
          <div className="draw-zone" key={draw.entry} ref={drawZone}>
            {draw.repeated ? <p className="draw-repeat" role="status">今天已经抽过了哦，明天再来吧</p> : null}
            <div className={`drawn-card${keeping ? " keep-out" : ""}`}>
              <div
                className={`draw-flip${drawFlipped ? " flipped" : ""}`}
                role="button"
                tabIndex={0}
                aria-label={`今日卡：${drawn.name}，点一下翻面，背面是今天的心情`}
                aria-pressed={drawFlipped}
                onClick={flipDrawn}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    flipDrawn();
                  }
                }}
              >
                <div className="draw-flip-inner">
                  <div className="draw-face front" aria-hidden={drawFlipped}>
                    <img className="drawn-img" src={CARD_POOL[drawn.faceIndex]?.img} alt={`抽到的今日卡：${drawn.name}`} />
                  </div>
                  <div className="draw-face back" aria-hidden={!drawFlipped}>
                    <MoodBackFace moodWord={drawn.moodWord} date={drawn.date} />
                  </div>
                </div>
              </div>
              <div className="drawn-date">{cardDateText(drawn.date)}</div>
              <div className="draw-flip-hint">点卡片翻个面，背面藏着今天的心情</div>
            </div>
            <div className="draw-tags" role="group" aria-label="给这张卡选标签">
              {[...new Set([...CARD_TAGS, ...savedTags, ...customTags])].map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`chip${drawTags.includes(tag) ? " on" : ""}`}
                  aria-pressed={drawTags.includes(tag)}
                  disabled={cardBusy}
                  onClick={() => {
                    if (drawTags.includes(tag)) setEditedTags(drawTags.filter((t) => t !== tag));
                    else selectTag(tag);
                  }}
                >
                  {tag}
                </button>
              ))}
              {tagDraft === null ? (
                <button type="button" className="chip add-card-tag" disabled={cardBusy} onClick={() => setTagDraft("")}>＋ 自定义</button>
              ) : (
                <form className="card-tag-editor" onSubmit={(event) => { event.preventDefault(); if (!cardBusy) addCustomTag(); }}>
                  <input aria-label="自定义标签" placeholder="最多 12 字" maxLength={12} value={tagDraft} autoFocus disabled={cardBusy}
                    onChange={(event) => setTagDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setTagDraft(null);
                      if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault();
                    }} />
                  <button type="submit" disabled={cardBusy || !tagDraft.trim()}>添加</button>
                  <button type="button" aria-label="取消自定义标签" disabled={cardBusy} onClick={() => setTagDraft(null)}>×</button>
                </form>
              )}
            </div>
            {needsManualKeep ? <p className="draw-keep-note" role="status">
              {tagDraft !== null ? "添加或取消自定义标签后，就可以收藏进盒子。" : "新标签还没存，收藏进盒子就能留下。"}
            </p> : null}
            <button type="button" className="keep-btn" disabled={cardBusy || tagDraft !== null} onClick={() => { haptic("light"); void keepCard("save"); }}>
              {savedCard ? (tagsChanged ? "更新标签并收起" : "已在盒子里（点此收起）") : "收藏进盒子"}
            </button>
            {needsManualKeep ? <button type="button" className="draw-discard" disabled={cardBusy}
              onClick={() => void keepCard("discard")}>放弃标签并收起</button> : null}
          </div>
        ) : null}

        {/* 今天怎么样 · Daily Card 收纳盒 */}
        <div className="box-area">
          <CatSticker cat="partner" className="box-sticker" img={catPartner} label="摸摸橘猫伙伴" />
          <img
            className={`box-img${boxBounce ? " bounce" : ""}`}
            key={boxBounce}
            src={boxImg}
            alt="Orange Days 收纳盒，点开翻看里面的卡"
            onClick={() => setBoxOpen((v) => !v)}
          />
          <div className="box-info">
            <div className="box-title hand">
              今天怎么样<span className="box-en hand">Daily Card</span>
            </div>
            <div className="box-count">
              已收 <b>{data.cards.length}</b> 张卡
            </div>
            <button
              type="button"
              className={`box-hint${boxOpen ? " open" : ""}`}
              aria-expanded={boxOpen}
              onClick={() => setBoxOpen((v) => !v)}
            >
              {boxOpen ? "收起盒子 " : "翻翻盒子里的卡 "}
              <span className="chev">▾</span>
            </button>
          </div>
        </div>
        <div className={`card-list${boxOpen ? " open" : ""}`}>
          {data.cards.map((c) => (
            <button
              key={c.id}
              type="button"
              className="card-thumb"
              aria-label={`打开卡片：${cardDateText(c.iso)} ${c.name}`}
              onClick={() => openCard(c)}
            >
              <img className="cardface" src={CARD_POOL[c.faceIndex]?.img} alt="" />
              <div className="thumb-date">{cardDateText(c.iso)}</div>
              {c.tags.length ? (
                <div className="thumb-tags">
                  {c.tags.map((t) => (
                    <span key={t}>{t}</span>
                  ))}
                </div>
              ) : null}
            </button>
          ))}
        </div>
      </section>

      {/* 点亮（首页小地图） */}
      <section aria-label="点亮的城市" className="xc-section sec-lit">
        <div className="cat-heading">
          <SecHead title="点亮" note="走到哪，吃到哪" />
          <CatSticker cat="orange" img={catOrange} label="摸摸抱橘子的小猫" />
        </div>
        <LitRouteCard
          shops={litShops}
          wishlist={litWishlist}
          litCityTotal={litCityTotal}
          provOf={provOf}
          goMap={goMap}
        />
      </section>

      {/* 跳舞的日子 */}
      <section aria-label="跳舞的日子" id="danceSection" className="xc-section sec-dancehome">
        <SecHead title="跳舞的日子" note="点一点，打开舞蹈历 ›" onClick={goDance} />
        <button type="button" className="heat-card dance-home-calendar" aria-label="打开舞蹈历" onClick={goDance}>
          <HeatGrid weeks={miniWeeks} withNums />
          <span className="heat-meta">
            <span>
              本月跳了 <b>{monthDances.length}</b> 次 · 周三社团课 20:00–22:00 雷打不动
            </span>
            <HeatScale />
          </span>
        </button>
        <button type="button" className="want-add" onClick={() => openSheet({ kind: "dance" })}>
          ＋ 记一次跳舞
        </button>
      </section>

      {/* 想吃清单 */}
      <section aria-label="想吃清单" className="xc-section sec-want">
        <img className="section-art art-wish" src={girlCatOrange} alt="" />
        <div className="cat-heading">
          <SecHead title="想吃清单" note="排排坐，等翻牌" />
          <CatSticker cat="nap" img={catNap} label="摸摸打盹的小橘猫" />
        </div>
        <div className="want-list">
          {data.wishlist.length === 0 ? (
            <p className="want-empty">清单空啦，点下面「＋ 想吃一家」记一家惦记的店。</p>
          ) : (
            visibleWishlist.map((w, idx) => (
              <SwipeRow
                key={w.id}
                className="want-swipe-row"
                deleteLabel={`删除想吃的${w.name}`}
                onDelete={() => deleteWishMutation.mutate(w.id)}
              >
                <div className="want-item" onClick={() => showToast(`${w.name} · ${w.city}`)}>
                  <div className="want-top">
                    <span className={`want-dot${idx % 3 === 1 ? " yellow" : idx % 3 === 2 ? " green" : ""}`} />
                    <div className="want-main">
                      <div className="want-name">
                        {w.name}
                        {w.isSeed ? <SeedTag /> : null}
                      </div>
                      <div className="want-sub">
                        {w.city}
                        {w.address ? ` · ${w.address}` : ""}
                        {w.note ? ` · ${w.note}` : ""}
                      </div>
                    </div>
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="wish-eat"
                      aria-label={`把${w.name}记成吃过了`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openSheet({
                          kind: "shop",
                          title: "吃过了 · 记下来",
                          hint: "店名和城市给你填好啦，选个品类就能记下来。",
                          wish: w,
                          name: w.name,
                          city: w.city,
                          note: w.note,
                        });
                      }}
                    >
                      <span aria-hidden="true">✓</span> 吃过了
                    </button>
                    <MapPin query={w.name} city={w.city} address={w.address} />
                    <EditAct
                      label={`编辑想吃的${w.name}`}
                      onEdit={() => openSheet({ kind: "wish", editWish: w })}
                    />
                  </div>
                </div>
              </SwipeRow>
            ))
          )}
        </div>
        {data.wishlist.length > 3 ? (
          <button
            type="button"
            className="fold-more-btn"
            aria-expanded={wishExpanded}
            onClick={() => setWishExpanded((v) => !v)}
          >
            {wishExpanded ? "收起想吃清单 ▴" : `展开更多（还有 ${data.wishlist.length - 3} 家）▾`}
          </button>
        ) : null}
        <button type="button" className="want-add" onClick={() => openSheet({ kind: "wish" })}>
          ＋ 想吃一家
        </button>
      </section>

      <p className="foot-note hand">小小橙子，大大快乐。</p>
    </div>
  );
}

// ---------- 地图视图 ----------
function MapView({
  data,
  provInfo,
  selectedProv,
  setSelectedProv,
  selectedCity,
  setSelectedCity,
  openSheet,
  showToast,
  focusShopId,
  onClearFocus,
  onOpenPhoto,
}: {
  data: State;
  provInfo: (key: string) => ProvInfo;
  selectedProv: string;
  setSelectedProv: (k: string) => void;
  selectedCity: string;
  setSelectedCity: (c: string) => void;
  openSheet: (s: Sheet) => void;
  showToast: (m: string) => void;
  focusShopId: number | null;
  onClearFocus: () => void;
  onOpenPhoto: (urls: string[], index: number, title?: string) => void;
}) {
  const queryClient = useQueryClient();
  const [openShopId, setOpenShopId] = useState<number | null>(null);
  const [provFading, setProvFading] = useState(false);
  const provAreaRef = useRef<HTMLDivElement>(null);
  const cityChipsRef = useRef<HTMLDivElement>(null);
  const fadeTimer = useRef<number | null>(null);
  const [filterKeyword, setFilterKeyword] = useState("");
  const [filterType, setFilterType] = useState<"全部" | "已吃" | "想吃">("全部");
  const [filterStar, setFilterStar] = useState<"全部" | "4★+" | "5★">("全部");
  const [expandedShopCities, setExpandedShopCities] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    return () => {
      if (fadeTimer.current) window.clearTimeout(fadeTimer.current);
    };
  }, []);

  useEffect(() => {
    if (focusShopId == null) return;
    setFilterKeyword("");
    setFilterType("全部");
    setFilterStar("全部");
    setOpenShopId(focusShopId);
    onClearFocus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusShopId]);

  const keyword = filterKeyword.trim().toLowerCase();
  const isFiltering = keyword.length > 0 || filterType !== "全部" || filterStar !== "全部";
  const matchShop = (s: Shop) => {
    if (filterType === "想吃") return false;
    if (filterStar === "4★+" && s.stars < 4) return false;
    if (filterStar === "5★" && s.stars < 5) return false;
    if (!keyword) return true;
    const hay = [s.name, s.city, s.address ?? "", s.note ?? "", ...(s.dishes ?? [])].join(" ").toLowerCase();
    return hay.includes(keyword);
  };
  const matchWish = (w: Wish) => {
    if (filterType === "已吃") return false;
    if (filterStar !== "全部") return false;
    if (!keyword) return true;
    const hay = [w.name, w.city, w.address ?? "", w.note ?? ""].join(" ").toLowerCase();
    return hay.includes(keyword);
  };
  const filteredShops = useMemo(() => data.shops.filter(matchShop), [data.shops, keyword, filterType, filterStar]);
  const filteredWishes = useMemo(() => data.wishlist.filter(matchWish), [data.wishlist, keyword, filterType, filterStar]);

  const deleteShopMutation = useMutation({
    mutationFn: (id: number) => api.deleteShop({ id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("删掉啦");
    },
  });
  const deleteWishMutation = useMutation({
    mutationFn: (id: number) => api.deleteWish({ id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("删掉啦");
    },
  });

  const wishProvOf = (w: Wish): string | null => {
    if (w.prov) return w.prov;
    const byCity = data.shops.find((s) => cityOf(s) === normCity(w.city))?.prov;
    return byCity ?? CITY_PROV[normCity(w.city)] ?? null;
  };

  const cityBlockWishes = (city: string) =>
    filteredWishes.filter((w) => wishProvOf(w) === selectedProv && cityOf({ city: w.city, prov: selectedProv }) === city);

  const litProvs = useMemo(() => {
    const seen: string[] = [];
    for (const s of data.shops) if (!seen.includes(s.prov)) seen.push(s.prov);
    return seen;
  }, [data.shops]);
  const pinOrder = useMemo(() => {
    const order = [...litProvs];
    for (const w of data.wishlist) {
      const k = wishProvOf(w);
      if (k && !order.includes(k)) order.push(k);
    }
    return order;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [litProvs, data.wishlist, data.shops]);

  const shopsOfCity = (city: string) => filteredShops.filter((s) => s.prov === selectedProv && cityOf(s) === city);
  const citiesOfProv = (key: string) => {
    const out: string[] = [];
    for (const s of data.shops) {
      const city = cityOf(s);
      if (s.prov === key && !out.includes(city)) out.push(city);
    }
    if (key === "guangdong") {
      out.sort((a, b) => GD_CITY_ORDER.indexOf(a) - GD_CITY_ORDER.indexOf(b));
    }
    return out;
  };
  const wishCitiesOfProv = (key: string) => {
    const out: string[] = [];
    for (const w of data.wishlist) {
      const city = cityOf({ city: w.city, prov: key });
      if (wishProvOf(w) === key && !out.includes(city)) out.push(city);
    }
    return out;
  };
  const allCitiesOfProv = (key: string) => {
    const out = citiesOfProv(key);
    for (const c of wishCitiesOfProv(key)) if (!out.includes(c)) out.push(c);
    if (key === "guangdong") {
      out.sort((a, b) => GD_CITY_ORDER.indexOf(a) - GD_CITY_ORDER.indexOf(b));
    }
    return out;
  };

  const sel = provInfo(selectedProv);
  const selCities = allCitiesOfProv(selectedProv);
  const shownCity = selectedCity !== "全部" && selCities.includes(selectedCity) ? selectedCity : "全部";
  const litProvCount = litProvs.length;
  const litCityCount = new Set(data.shops.map(cityOf).filter(Boolean)).size;
  const posTable = PROV_CITY_POS[selectedProv];

  const selectProv = (key: string) => {
    if (key === selectedProv) return;
    // 先淡出旧省，再换成新省淡入
    setProvFading(true);
    if (fadeTimer.current) window.clearTimeout(fadeTimer.current);
    fadeTimer.current = window.setTimeout(() => {
      setSelectedProv(key);
      setSelectedCity("全部");
      setOpenShopId(null);
      setProvFading(false);
      provAreaRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 190);
  };
  const selectCity = (name: string, scroll?: boolean) => {
    setSelectedCity(name);
    if (scroll) cityChipsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const renderShopItem = (s: Shop) => (
    <SwipeRow
      key={s.id}
      className="shop-item"
      deleteLabel={`删除${s.name}`}
      onDelete={() => deleteShopMutation.mutate(s.id)}
    >
      <div className="shop-summary shop-summary-stacked">
        <button
          type="button"
          className="shop-row shop-row-card"
          aria-label={`${s.name}，点开看小细节`}
          aria-expanded={openShopId === s.id}
          onClick={() => setOpenShopId(openShopId === s.id ? null : s.id)}
        >
          <span className="shop-card-top">
            <img src={CAT_MAP.get(s.cat)?.img ?? CAT_MAP.get("other")!.img} alt="" />
            <span className="shop-name">
              {s.name}
              {s.isSeed ? <SeedTag /> : null}
            </span>
          </span>
          <span className="shop-meta-inline">
            <span className="shop-stars" aria-label={`${s.stars} 星`}>
              <Stars n={s.stars} />
            </span>
            {" · "}
            {CAT_MAP.get(s.cat)?.name ?? "其他"}
            {" · "}
            {s.city}
            {" · "}
            <span className="shop-meta-date">{fmtMD(s.date)}</span>
          </span>
        </button>
        <div className="shop-card-foot">
          <div className="row-actions">
            <MapPin query={s.name} city={s.city} address={s.address} />
          </div>
        </div>
      </div>
      {openShopId === s.id ? (
        <div className="shop-detail" style={{ display: "block" }}>
          {fmtMD(s.date)}去 · {CAT_MAP.get(s.cat)?.name ?? "其他"}，记了 {s.stars} 颗星
          {s.address ? ` · ${s.address}` : ""}
          {s.note ? ` · ${s.note}` : ""}
          {s.dishes && s.dishes.length > 0 ? (
            <div className="dish-chips">
              {s.dishes.map((d, i) => (
                <span key={i} className="dish-chip">
                  {d}
                </span>
              ))}
            </div>
          ) : null}
          {s.photoUrls && s.photoUrls.length > 0 ? (
            <div className="photo-grid">
              {s.photoUrls.map((url, i) => (
                <button
                  key={i}
                  type="button"
                  className="photo-grid-thumb"
                  aria-label={`看${s.name}的第${i + 1}张照片`}
                  onClick={() => onOpenPhoto(s.photoUrls, i, s.name)}
                >
                  <img src={url} alt="" />
                </button>
              ))}
            </div>
          ) : null}
          <div className="shop-del">
            <button
              type="button"
              className="shop-edit-btn"
              aria-label={`编辑${s.name}的记录`}
              onClick={() =>
                openSheet({
                  kind: "shop",
                  title: "改一改",
                  hint: "把记错的地方改过来就好。",
                  editShop: s,
                })
              }
            >
              编辑
            </button>
          </div>
        </div>
      ) : null}
    </SwipeRow>
  );

  const renderWishItem = (w: Wish) => (
    <SwipeRow
      key={`w-${w.id}`}
      className="shop-item wish-shop"
      deleteLabel={`删除想吃的${w.name}`}
      onDelete={() => deleteWishMutation.mutate(w.id)}
    >
      <div className="shop-row-body">
        <div className="shop-card-top">
          <img className="wish-pin-ic" src={wishPin} alt="" />
          <div className="shop-name">
            {w.name}
            <span className="wish-tag">想吃</span>
            {w.isSeed ? <SeedTag /> : null}
          </div>
        </div>
        <div className="shop-card-bottom">
          <div className="shop-cat wish-meta">
            还没吃 · {w.city}
            {w.address ? ` · ${w.address}` : ""}
            {w.note ? ` · ${w.note}` : ""}
          </div>
          <div className="row-actions">
            <button
              type="button"
              className="wish-eat"
              aria-label={`把${w.name}记成吃过了`}
              onClick={() =>
                openSheet({
                  kind: "shop",
                  title: "吃过了 · 记下来",
                  hint: "店名和城市给你填好啦，选个品类就能记下来。",
                  wish: w,
                  name: w.name,
                  city: w.city,
                  note: w.note,
                })
              }
            >
              吃过了
            </button>
            <MapPin query={w.name} city={w.city} address={w.address} />
            <EditAct
              label={`编辑想吃的${w.name}`}
              onEdit={() => openSheet({ kind: "wish", editWish: w })}
            />
          </div>
        </div>
      </div>
    </SwipeRow>
  );

  const cityBlock = (city: string, withTitle: boolean) => {
    const wishes = cityBlockWishes(city);
    const shopList = shopsOfCity(city);
    const isCityExpanded = expandedShopCities.has(city);
    const visibleShops = !isFiltering && shopList.length > 5 && !isCityExpanded ? shopList.slice(0, 5) : shopList;
    return (
      <div key={city}>
        {withTitle ? (
          <div className="shop-group-title hand">
            {city || "待确认城市"}
            <span className="cnt">
              {[
                shopList.length ? `${shopList.length} 家店` : "",
                wishes.length ? `想吃 ${wishes.length} 家` : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        ) : null}
        {visibleShops.map(renderShopItem)}
        {!isFiltering && shopList.length > 5 ? (
          <button
            type="button"
            className="fold-more-btn"
            aria-expanded={isCityExpanded}
            onClick={() =>
              setExpandedShopCities((prev) => {
                const next = new Set(prev);
                if (next.has(city)) next.delete(city);
                else next.add(city);
                return next;
              })
            }
          >
            {isCityExpanded ? "收起 ▴" : `展开更多（还有 ${shopList.length - 5} 家）▾`}
          </button>
        ) : null}
        {wishes.map(renderWishItem)}
      </div>
    );
  };

  return (
    <div className="map-view">
      <header className="map-head">
        <div className="map-head-text">
          <h2 className="view-title hand">点亮的地图</h2>
          <p className="map-stats">
            已点亮 <b>{litProvCount}</b> 个省 · <b>{litCityCount}</b> 个城市 · <b>{data.shops.length}</b> 家店
          </p>
        </div>
        <img className="girl-map-img" src={girlMap} alt="拿着地图看的小姐姐" />
      </header>

      <ZoomableMap className="map-stage" key={`china-${selectedProv}`}>
        <img className="map-base-img" src={mapChina} alt="手绘中国地图，点亮的省各钉着一颗小钉子" />
        {pinOrder.map((key) => {
          const p = provInfo(key);
          if (!Number.isFinite(p.x)) return null;
          const isLit = litProvs.includes(key);
          return (
            <button
              key={key}
              type="button"
              className={`prov-pin-btn${selectedProv === key ? " sel" : ""}`}
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
              aria-label={`${p.full}${isLit ? "（已点亮，点开看这个省）" : "（有想吃的店，点开看这个省）"}`}
              onClick={() => selectProv(key)}
            >
              <img src={pinLit} alt="" className={isLit ? undefined : "pin-unlit-img"} />
            </button>
          );
        })}
      </ZoomableMap>

      {pinOrder.some((key) => !litProvs.includes(key)) ||
      wishCitiesOfProv(selectedProv).some((c) => shopsOfCity(c).length === 0) ? (
        <p className="pin-legend">
          <img src={pinLit} alt="" />
          橙钉是吃过的
          <img className="pin-unlit-img" src={pinLit} alt="" />
          灰钉是想吃还没吃的
        </p>
      ) : null}

      <div className="prov-chips" role="group" aria-label="切换省份">
        {pinOrder.map((key) => {
          const isLit = litProvs.includes(key);
          return (
            <button
              key={key}
              type="button"
              className={`city-chip${selectedProv === key ? " on" : ""}`}
              aria-pressed={selectedProv === key}
              onClick={() => selectProv(key)}
            >
              {provInfo(key).short}
              {isLit ? null : <span className="chip-tag">想吃</span>}
            </button>
          );
        })}
      </div>

      <div className="view-filter-bar">
        <div className="view-filter-search">
          <input
            type="search"
            aria-label="筛选地图记录"
            placeholder="搜店名 / 菜品 / 城市 / 地址 / 备注"
            value={filterKeyword}
            onChange={(e) => setFilterKeyword(e.target.value)}
          />
          {filterKeyword ? (
            <button type="button" className="view-filter-clear" aria-label="清空" onClick={() => setFilterKeyword("")}>
              ×
            </button>
          ) : null}
        </div>
        <div className="view-filter-pills" role="group" aria-label="按类型筛选">
          {(["全部", "已吃", "想吃"] as const).map((t) => (
            <button
              key={t}
              type="button"
              className="view-filter-pill"
              aria-pressed={filterType === t}
              onClick={() => setFilterType(t)}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="view-filter-pills" role="group" aria-label="按星级筛选">
          {(["全部", "4★+", "5★"] as const).map((t) => (
            <button
              key={t}
              type="button"
              className="view-filter-pill"
              aria-pressed={filterStar === t}
              onClick={() => setFilterStar(t)}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className={`prov-area${provFading ? " fading" : ""}`} ref={provAreaRef}>
        <button
          type="button"
          className="add-shop-btn"
          onClick={() =>
            openSheet({ kind: "shop", title: "记一家新店", hint: "写下店名和城市，再选个品类。",
              ...(shownCity !== "全部" && shownCity ? { city: shownCity, prov: selectedProv } : {}),
            })
          }
        >
          ＋ 记一家新店
        </button>
        {isFiltering ? (
          <div>
            {filteredShops.length === 0 && filteredWishes.length === 0 ? (
              <p className="view-filter-empty-hint">没有匹配的店，换个关键词或筛选条件试试。</p>
            ) : (
              <>
                <div className="shop-group-title hand">
                  筛选结果
                  <span className="cnt">
                    {[
                      filteredShops.length ? `${filteredShops.length} 家吃过` : "",
                      filteredWishes.length ? `${filteredWishes.length} 家想吃` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
                {filteredShops.map(renderShopItem)}
                {filteredWishes.map(renderWishItem)}
              </>
            )}
          </div>
        ) : (
          <>
            <div className="prov-head">
              <div><span className="prov-name hand">{sel.full}</span><span className="prov-hint">点上面的省，可以换着看</span></div>
              <CatSticker cat="peek" img={catPeek} label="摸摸探头的小三花" />
            </div>
            <ZoomableMap className="map-stage prov-stage compact-pins" province={selectedProv} key={selectedProv}>
              {sel.map ? (
                <img className="map-base-img" src={sel.map} alt={`${sel.full}手绘地图`} />
              ) : (
                <div className="prov-placeholder">
                  <img src={orangeWhole} alt="" />
                  <p>{sel.short}的地图还没画好，画好了就接进来</p>
                </div>
              )}
              {sel.map && posTable
                ? selCities.map((name) => {
                    const pos = posTable[name];
                    if (!pos) return null;
                    const lit = shopsOfCity(name).length > 0;
                    return (
                      <button
                        key={name}
                        type="button"
                        className={`city-pin-btn${shownCity === name ? " sel" : ""}`}
                        style={{ left: `${pos[0]}%`, top: `${pos[1]}%` }}
                        aria-label={`${name}${lit ? "（已点亮）" : "（想吃，还没吃）"}`}
                        onClick={() => selectCity(name, true)}
                      >
                        <img src={pinLit} alt="" className={lit ? undefined : "pin-unlit-img"} />
                      </button>
                    );
                  })
                : null}
            </ZoomableMap>
            <div className="city-chips" ref={cityChipsRef} role="group" aria-label="按城市筛选">
              {["全部", ...selCities].map((name) => {
                const wishOnly = name !== "全部" && shopsOfCity(name).length === 0 && wishCitiesOfProv(selectedProv).includes(name);
                return (
                  <button
                    key={name}
                    type="button"
                    className={`city-chip${shownCity === name ? " on" : ""}`}
                    aria-pressed={shownCity === name}
                    onClick={() => selectCity(name)}
                  >
                  {name || "待确认城市"}
                    {wishOnly ? <span className="chip-tag">想吃</span> : null}
                  </button>
                );
              })}
            </div>
            <div>
              {selCities.length === 0 ? (
                <p className="want-empty">这个省还没记过店，点上面「＋ 记一家新店」记第一家吧。</p>
              ) : shownCity === "全部" ? (
                selCities.map((city) => cityBlock(city, true))
              ) : (
                cityBlock(shownCity, false)
              )}
            </div>
          </>
        )}
      </div>
      <p className="foot-note hand">一个地方一个地方，慢慢点亮。</p>
    </div>
  );
}

// ---------- 时间线 ----------
type TlEntry =
  | { kind: "eat"; iso: string; shop: Shop }
  | { kind: "dance"; iso: string; dance: Dance }
  | { kind: "card"; iso: string; card: Card }
  | { kind: "mood"; iso: string; mood: Mood };

const TL_PREVIEW = 7;

function TimelineView({
  data,
  onPreviewEntry,
  openSheet,
  showToast,
}: {
  data: State;
  onPreviewEntry: (entry: TimelinePreviewEntry) => void;
  openSheet: (s: Sheet) => void;
  showToast: (m: string) => void;
}) {
  const queryClient = useQueryClient();
  const deleteMoodMutation = useMutation({
    mutationFn: (id: number) => api.deleteMood({ id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("删掉啦");
    },
  });
  const entries = useMemo<TlEntry[]>(() => {
    const rank = { eat: 0, dance: 1, card: 2, mood: 3 } as const;
    const list: TlEntry[] = [
      ...data.shops.map((s): TlEntry => ({ kind: "eat", iso: s.date, shop: s })),
      ...data.dances.map((d): TlEntry => ({ kind: "dance", iso: d.date, dance: d })),
      ...data.cards.map((c): TlEntry => ({ kind: "card", iso: c.iso, card: c })),
      ...data.moods.map((m): TlEntry => ({ kind: "mood", iso: m.date, mood: m })),
    ];
    return list.sort((a, b) =>
      a.iso !== b.iso ? (a.iso < b.iso ? 1 : -1) : rank[a.kind] - rank[b.kind],
    );
  }, [data]);

  const [moreOpen, setMoreOpen] = useState(false);
  const [tlKeyword, setTlKeyword] = useState("");
  const [tlType, setTlType] = useState<"all" | "eat" | "dance" | "moodcard">("all");
  const tlQuery = tlKeyword.trim().toLowerCase();
  const isFilteringTl = tlQuery.length > 0 || tlType !== "all";
  const filteredEntries = useMemo(() => {
    if (!isFilteringTl) return entries;
    return entries.filter((e) => {
      if (tlType === "eat" && e.kind !== "eat") return false;
      if (tlType === "dance" && e.kind !== "dance") return false;
      if (tlType === "moodcard" && e.kind !== "card" && e.kind !== "mood") return false;
      if (!tlQuery) return true;
      const parts =
        e.kind === "eat"
          ? [e.shop.name, e.shop.city, e.shop.address, e.shop.note, ...(e.shop.dishes ?? [])]
          : e.kind === "dance"
            ? [e.dance.studio, e.dance.style, e.dance.city, e.dance.address, e.dance.note, e.dance.timeText]
            : e.kind === "card"
              ? [e.card.name, ...(e.card.tags ?? []), e.card.moodWord]
              : [e.mood.word, e.mood.note];
      return parts.filter(Boolean).join(" ").toLowerCase().includes(tlQuery);
    });
  }, [entries, isFilteringTl, tlType, tlQuery]);
  const now = new Date();
  const year = now.getFullYear();
  const today = todayIso();

  // 这一年点阵：当前自然年，一天一个点（原版 renderDots）
  const dots = useMemo(() => {
    const lit = new Set(entries.map((e) => e.iso));
    const jan1 = new Date(year, 0, 1);
    const offset = (jan1.getDay() + 6) % 7;
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const totalCols = Math.ceil((offset + 365 + (leap ? 1 : 0)) / 7);
    const monthLabels: { m: number; col: number }[] = [];
    let daysBefore = 0;
    for (let m = 1; m <= 12; m++) {
      monthLabels.push({ m, col: Math.floor((offset + daysBefore) / 7) + 1 });
      daysBefore += new Date(year, m, 0).getDate();
    }
    const cells: { iso: string; cls: string; title: string }[] = [];
    const cur = new Date(year, 0, 1);
    while (cur.getFullYear() === year) {
      const iso = isoOf(cur);
      let cls = "tl-dot";
      if (lit.has(iso)) cls += " lit";
      if (iso === today) cls += " today";
      else if (iso > today) cls += " future";
      cells.push({
        iso,
        cls,
        title: `${cur.getMonth() + 1} 月 ${cur.getDate()} 日${lit.has(iso) ? " · 有记录" : ""}`,
      });
      cur.setDate(cur.getDate() + 1);
    }
    return { offset, totalCols, monthLabels, cells };
  }, [entries, year, today]);

  // 那年今日（原版 renderMemory 的判定与措辞）
  const memories = useMemo(() => {
    const ty = now.getFullYear();
    const tm = now.getMonth() + 1;
    const td = now.getDate();
    const hits: { label: string; e: TlEntry }[] = [];
    for (const e of entries) {
      const dt = parseIso(e.iso);
      const y = dt.getFullYear();
      const m = dt.getMonth() + 1;
      const d = dt.getDate();
      if (d !== td) continue;
      if (y === ty && m === tm) continue;
      if (y < ty && m !== tm) continue;
      let label: string;
      if (y < ty) label = ty - y === 1 ? "去年的今天" : `${y} 年的今天`;
      else if (m < tm) label = tm - m === 1 ? "上个月的今天" : `${tm - m} 个月前的今天`;
      else continue;
      hits.push({ label, e });
    }
    return hits;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries]);

  const memoryLine = (e: TlEntry): ReactNode => {
    if (e.kind === "eat")
      return (
        <>
          在<b>{e.shop.city}</b>吃了<b>{e.shop.name}</b>
        </>
      );
    if (e.kind === "dance")
      return e.dance.studio ? (
        <>
          在<b>{e.dance.studio}</b>跳了 {durText(e.dance.minutes)} 舞
        </>
      ) : (
        <>跳了 {durText(e.dance.minutes)} 舞</>
      );
    if (e.kind === "card") return <>收了一张「{e.card.name}」卡</>;
    return <>心情是「{e.mood.word}」</>;
  };

  const monthGroups = useMemo(() => {
    const groups: { key: string; y: number; m: number; list: TlEntry[] }[] = [];
    for (const e of filteredEntries) {
      const dt = parseIso(e.iso);
      const key = `${dt.getFullYear()}-${p2(dt.getMonth() + 1)}`;
      const tail = groups[groups.length - 1];
      if (tail && tail.key === key) tail.list.push(e);
      else groups.push({ key, y: dt.getFullYear(), m: dt.getMonth() + 1, list: [e] });
    }
    return groups;
  }, [filteredEntries]);

  const monthSum = (list: TlEntry[]) => {
    const eat = list.filter((e) => e.kind === "eat").length;
    const dance = list.filter((e) => e.kind === "dance").length;
    const mood = list.filter((e) => e.kind === "card" || e.kind === "mood").length;
    const parts: string[] = [];
    if (eat) parts.push(`吃了 ${eat} 家`);
    if (dance) parts.push(`跳了 ${dance} 次舞`);
    if (mood) parts.push(`收了 ${mood} 张卡`);
    return parts.join(" · ");
  };

  // 默认只露最近 TL_PREVIEW 条，其余折叠；折叠在单月超过上限时也按条数清爽切开，
  // 展开或搜索/类型筛选时整月完整展示，不把命中的老月份藏起来。
  const previewGroups = useMemo(() => {
    if (moreOpen || isFilteringTl) return monthGroups;
    const out: typeof monthGroups = [];
    let shown = 0;
    for (const g of monthGroups) {
      if (shown >= TL_PREVIEW) break;
      const remaining = TL_PREVIEW - shown;
      if (g.list.length <= remaining) {
        out.push(g);
        shown += g.list.length;
      } else {
        out.push({ ...g, list: g.list.slice(0, remaining) });
        shown += remaining;
      }
    }
    return out;
  }, [monthGroups, moreOpen, isFilteringTl]);
  const shownCount = previewGroups.reduce((a, g) => a + g.list.length, 0);
  const moreCount = Math.max(0, filteredEntries.length - shownCount);

  const renderMonthGroup = (g: (typeof monthGroups)[number]) => (
    <div key={g.key} className="tl-month-block">
      <div className="tl-month-head">
        <img className="tl-doodle" src={DOODLES[(g.m - 1) % DOODLES.length]} alt="" />
        <span className="tl-month-name hand">
          {g.y !== year ? `${g.y} 年 ` : ""}
          {g.m} 月
        </span>
        <span className="tl-month-sum">{monthSum(g.list)}</span>
      </div>
      <div className="tl-entries">{g.list.map(entryCard)}</div>
    </div>
  );

  const entryCard = (e: TlEntry) => {
    const dt = parseIso(e.iso);
    const onClick = () => {
      const { kind, iso } = e;
      switch (kind) {
        case "eat": {
          const cat = CAT_MAP.get(e.shop.cat) ?? CAT_MAP.get("other")!;
          onPreviewEntry({
            kind, iso, title: e.shop.name, catName: cat.name, catImg: cat.img,
            stars: e.shop.stars, city: e.shop.city, address: e.shop.address,
            note: e.shop.note, dishes: e.shop.dishes, photoUrls: e.shop.photoUrls,
          });
          break;
        }
        case "dance":
          onPreviewEntry({ ...e.dance, kind, iso });
          break;
        case "card":
          onPreviewEntry({
            kind, iso, name: e.card.name, faceImg: CARD_POOL[e.card.faceIndex]?.img,
            moodWord: e.card.moodWord, tags: e.card.tags,
          });
          break;
        case "mood":
          onPreviewEntry({
            kind, iso, word: e.mood.word, note: e.mood.note,
            faceImg: MOOD_FACES.find((f) => f.word === e.mood.word)?.img ?? orangeWhole,
          });
          break;
      }
    };
    if (e.kind === "mood") {
      const key = `mood-${e.iso}-${e.mood.id}`;
      return (
        <SwipeRow
          key={key}
          className="tl-swipe-row"
          deleteLabel="删除这条心情记录"
          onDelete={() => deleteMoodMutation.mutate(e.mood.id)}
        >
          <div className="tl-card tl-card-row">
            <button
              type="button"
              className="tl-card-main"
              aria-label={`${dt.getMonth() + 1} 月 ${dt.getDate()} 日的心情记录，查看小卡片`}
              aria-haspopup="dialog"
              onClick={onClick}
            >
              <div className="tl-anchor">
                <div className="d">{dt.getDate()}</div>
                <div className="w">周{DOW_NAMES[dt.getDay()]}</div>
              </div>
              <div className="tl-body">
                <img
                  className="tl-mood-img"
                  src={MOOD_FACES.find((f) => f.word === e.mood.word)?.img ?? orangeWhole}
                  alt=""
                />
                <div className="tl-main">
                  <div className="tl-name">心情 · {e.mood.word}</div>
                  {e.mood.note ? <div className="tl-sub">{e.mood.note}</div> : null}
                </div>
              </div>
            </button>
            <div className="row-actions tl-card-actions">
              <EditAct label="编辑这条心情记录" onEdit={() => openSheet({ kind: "mood", editMood: e.mood })} />
            </div>
          </div>
        </SwipeRow>
      );
    }
    return (
      <button
        key={`${e.kind}-${e.iso}-${e.kind === "eat" ? e.shop.id : e.kind === "dance" ? e.dance.id : e.card.id}`}
        type="button"
        className="tl-card"
        aria-label={`${dt.getMonth() + 1} 月 ${dt.getDate()} 日的记录，查看小卡片`}
        aria-haspopup="dialog"
        onClick={onClick}
      >
        <div className="tl-anchor">
          <div className="d">{dt.getDate()}</div>
          <div className="w">周{DOW_NAMES[dt.getDay()]}</div>
        </div>
        <div className="tl-body">
          {e.kind === "eat" ? (
            <>
              <img className="tl-ic" src={CAT_MAP.get(e.shop.cat)?.img ?? CAT_MAP.get("other")!.img} alt="" />
              <div className="tl-main">
                <div className="tl-name">
                  {e.shop.name}
                  {e.shop.isSeed ? <SeedTag /> : null}
                </div>
                <div className="tl-sub">
                  {CAT_MAP.get(e.shop.cat)?.name ?? "其他"} · {e.shop.city}
                </div>
              </div>
              <div className="tl-stars">
                <Stars n={e.shop.stars} />
              </div>
            </>
          ) : e.kind === "dance" ? (
            <>
              <img className="tl-dance-img" src={danceStyleImg(e.dance.style)} alt="" />
              <div className="tl-main">
                <div className="tl-name">
                  {e.dance.studio || "跳舞"}
                  {e.dance.isSeed ? <SeedTag /> : null}
                </div>
                <div className="tl-sub">
                  跳了 {durText(e.dance.minutes)}
                  {e.dance.style ? ` · ${e.dance.style}` : ""}
                  {e.dance.timeText ? ` · ${e.dance.timeText}` : ""}
                </div>
              </div>
            </>
          ) : e.kind === "card" ? (
            <>
              <img className="tl-mood-img" src={CARD_POOL[e.card.faceIndex]?.img} alt="" />
              <div className="tl-main">
                <div className="tl-name">
                  {e.card.name}
                  {e.card.isSeed ? <SeedTag /> : null}
                </div>
                <div>
                  {e.card.tags.length ? (
                    e.card.tags.map((t) => (
                      <span key={t} className="tl-tag">
                        {t}
                      </span>
                    ))
                  ) : (
                    <span className="tl-sub">Daily Card</span>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </div>
      </button>
    );
  };

  return (
    <div className="timeline-view">
      <header className="view-head">
        <img className="tl-hero" src={tlHero} alt="小姐姐趴着翻相册，旧照片散在身边" />
        <div className="cat-heading">
          <div>
            <h2 className="view-title hand">时间线</h2>
            <p className="view-sub">吃过的、跳过的、收下的日子，都在这一条河里</p>
          </div>
          <CatSticker cat="walk" img={catWalk} label="摸摸散步的小橘白" />
        </div>
      </header>

      <section aria-label="这一年" className="xc-section" style={{ marginTop: 26 }}>
        <SecHead title="这一年" note={`${year} 年`} />
        <div className="tl-year-card">
          <div className="tl-months" style={{ gridTemplateColumns: `repeat(${dots.totalCols}, 1fr)` }}>
            {dots.monthLabels.map(({ m, col }) => (
              <span key={m} style={{ gridColumnStart: col }}>
                {m}月
              </span>
            ))}
          </div>
          <div className="tl-dots">
            {Array.from({ length: dots.offset }, (_, i) => (
              <span key={`pad-${i}`} />
            ))}
            {dots.cells.map((c) => (
              <span key={c.iso} className={c.cls} title={c.title} />
            ))}
          </div>
          <div className="tl-dots-legend">
            <span className="lg">
              <i className="tl-lg-dot lit" />
              有记录的日子
            </span>
            <span className="lg">
              <i className="tl-lg-dot" />
              安安静静的日子
            </span>
            <span className="lg">
              <i className="tl-lg-dot today" />
              今天
            </span>
          </div>
        </div>
      </section>

      {memories.length ? (
        <section aria-label="那年今日">
          <div className="tl-memory">
            <div className="tl-memory-text">
              <div className="tl-memory-title hand">那年今日</div>
              {memories.map((h, i) => (
                <div key={i} className="tl-memory-line">
                  {h.label} · {memoryLine(h.e)}
                </div>
              ))}
            </div>
            <img className="tl-memory-env" src={tlEnv} alt="" />
          </div>
        </section>
      ) : null}

      <section aria-label="日子流水" className="tl-stream">
        <img className="section-art art-timeline" src={girlCatOrange} alt="" />
        <div className="view-filter-bar">
          <div className="view-filter-search">
            <input
              type="search"
              aria-label="筛选时间线记录"
              placeholder="搜店名 / 菜品 / 舞房 / 卡片 / 心情…"
              value={tlKeyword}
              onChange={(e) => setTlKeyword(e.target.value)}
            />
            {tlKeyword ? (
              <button type="button" className="view-filter-clear" aria-label="清空" onClick={() => setTlKeyword("")}>
                ×
              </button>
            ) : null}
          </div>
          <div className="view-filter-pills" role="group" aria-label="按记录类型筛选">
            {([
              ["all", "全部"],
              ["eat", "吃一顿"],
              ["dance", "跳舞"],
              ["moodcard", "心情·卡片"],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className="view-filter-pill"
                aria-pressed={tlType === key}
                onClick={() => setTlType(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {entries.length === 0 ? (
          <div className="tl-empty-state">
            <img className="tl-empty-img" src={tlEmpty} alt="小姐姐坐在打开的相册旁" />
            <p className="tl-empty">
              这条河还空着。
              <br />
              日子慢慢过，总会攒起来的。
            </p>
          </div>
        ) : filteredEntries.length === 0 ? (
          <p className="view-filter-empty-hint">没找到匹配的记录，换个关键词或分类试试。</p>
        ) : (
          <>
            {previewGroups.map(renderMonthGroup)}
            {filteredEntries.length > TL_PREVIEW && !isFilteringTl ? (
              <button
                type="button"
                className={`tl-more-btn${moreOpen ? " open" : ""}`}
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
              >
                {moreOpen ? "收起更早记录 ▴" : `展开更早记录（还有 ${moreCount} 条）▾`}
              </button>
            ) : null}
          </>
        )}
      </section>

      <p className="foot-note hand">慢慢过，慢慢攒。</p>
    </div>
  );
}

// ---------- 舞蹈历 ----------
function DanceView({
  data,
  openSheet,
  showToast,
  onOpenDance,
}: {
  data: State;
  openSheet: (s: Sheet) => void;
  showToast: (m: string) => void;
  onOpenDance: (d: Dance) => void;
}) {
  const haptic = useContext(HapticContext);
  const [filterKeyword, setFilterKeyword] = useState("");
  const [filterStyle, setFilterStyle] = useState("全部");
  const [danceExpanded, setDanceExpanded] = useState(false);
  const queryClient = useQueryClient();
  const weeks = useMemo(() => buildWeeks(data.dances, 8), [data.dances]);
  const previewWeeks = weeks.slice(-4);
  const [expanded, setExpanded] = useState(false);
  const [pickedDate, setPickedDate] = useState<string | null>(null);

  const deleteDanceMutation = useMutation({
    mutationFn: (id: number) => api.deleteDance({ id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("删掉啦");
    },
  });

  const rangeStart = weeks[0]?.start ?? todayIso();
  const end = parseIso(weeks[7]!.start);
  end.setDate(end.getDate() + 7);
  const rangeEnd = isoOf(end);
  const inRange = data.dances.filter((d) => d.date >= rangeStart && d.date < rangeEnd);
  const danceStyles = useMemo(() => {
    const out: string[] = [];
    for (const d of data.dances) if (d.style && !out.includes(d.style)) out.push(d.style);
    return out;
  }, [data.dances]);
  const danceQuery = filterKeyword.trim().toLowerCase();
  const isFilteringDance = danceQuery.length > 0 || filterStyle !== "全部";
  const filteredDances = useMemo(() => {
    const base = isFilteringDance ? data.dances : inRange;
    if (!isFilteringDance) return base;
    return base.filter((d) => {
      if (filterStyle !== "全部" && d.style !== filterStyle) return false;
      if (!danceQuery) return true;
      return [d.studio, d.style, d.city, d.address, d.note, d.timeText].filter(Boolean).join(" ").toLowerCase().includes(danceQuery);
    });
  }, [isFilteringDance, data.dances, inRange, filterStyle, danceQuery]);
  const totalMinutes = inRange.reduce((a, d) => a + d.minutes, 0);
  const totalHours = totalMinutes / 60;
  const toggleCalendar = () => {
    haptic("light");
    setExpanded(!expanded);
  };
  const pickDay = (iso: string, minutes: number) => {
    haptic(expanded ? "selection" : "light");
    setPickedDate(iso);
    setExpanded(true);
    const dt = parseIso(iso);
    showToast(`${dt.getMonth() + 1} 月 ${dt.getDate()} 日 周${DOW_NAMES[dt.getDay()]} · ${LEVEL_TEXT[levelOf(minutes)]}`);
  };

  return (
    <div id="viewDance" className="dance-view">
      <header className="view-head dance-head">
        <div>
          <h2 className="view-title hand">舞蹈历</h2>
          <p className="view-sub">一格一天，颜色越深，跳得越久。</p>
        </div>
        <img className="dance-hero" src={girlDanceOrange} alt="果小橙和橘子一起跳舞" />
      </header>

      <section aria-label="舞蹈月历" className="xc-section sec-dance-cal" style={{ marginTop: 26 }}>
        <div className={`heat-card dance-calendar${expanded ? " expanded" : ""}`}
          onClick={expanded ? undefined : toggleCalendar}>
          <button type="button" className="heat-toggle" aria-expanded={expanded} aria-controls="dance-month-grid"
            onClick={(e) => { e.stopPropagation(); toggleCalendar(); }}>
            <span className="hand">跳舞的日子</span>
            <span>{expanded ? "收起月历" : "点开看近两个月"} <span className="heat-chevron" aria-hidden="true">⌄</span></span>
          </button>
          <div className="heat-fold heat-preview" inert={expanded}>
            <div><HeatGrid weeks={previewWeeks} withNums focusIso={pickedDate} onPick={pickDay} /></div>
          </div>
          <div className="heat-fold" id="dance-month-grid" inert={!expanded}>
            <div>
              <HeatGrid weeks={weeks} withNums focusIso={pickedDate} onPick={pickDay} />
            </div>
          </div>
          <div className="heat-meta">
            <span>
              近两个月跳了 <b>{inRange.length}</b> 次 · 累计{" "}
              {Number.isInteger(totalHours) ? totalHours : totalHours.toFixed(1)} 小时
            </span>
            <HeatScale />
          </div>
        </div>
        <button type="button" className="dance-add-btn" onClick={() => openSheet({ kind: "dance" })}>
          ＋ 记一次跳舞
        </button>
      </section>

      <section aria-label="跳舞记录" className="xc-section sec-dance-rec">
        <div className="cat-heading">
          <SecHead title="跳舞记录" />
          <CatSticker cat="stretch" img={catStretch} label="摸摸伸懒腰的小奶牛猫" />
        </div>
        <div className="view-filter-bar">
          <div className="view-filter-search">
            <input
              type="search"
              aria-label="筛选跳舞记录"
              placeholder="搜舞房 / 舞种 / 城市 / 地址 / 备注…"
              value={filterKeyword}
              onChange={(e) => setFilterKeyword(e.target.value)}
            />
            {filterKeyword ? (
              <button type="button" className="view-filter-clear" aria-label="清空" onClick={() => setFilterKeyword("")}>
                ×
              </button>
            ) : null}
          </div>
          {danceStyles.length > 0 ? (
            <div className="view-filter-pills" role="group" aria-label="按舞种筛选">
              {["全部", ...danceStyles].map((s) => (
                <button
                  key={s}
                  type="button"
                  className="view-filter-pill"
                  aria-pressed={filterStyle === s}
                  onClick={() => { setFilterStyle(s); setDanceExpanded(false); }}
                >
                  {s}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="heat-card">
          {filteredDances.length === 0 ? (
            isFilteringDance ? (
              <p className="view-filter-empty-hint">没找到匹配的跳舞记录，换个关键词或舞种试试。</p>
            ) : (
              <p className="want-empty">还没有跳舞记录，跳完回来记一笔吧。</p>
            )
          ) : (
            <>
              <div className="dance-records plain">
                {(danceQuery || danceExpanded ? filteredDances : filteredDances.slice(0, 7)).map((d) => (
                  <DanceRecLine
                    key={d.id}
                    d={d}
                    seedTag
                    onEdit={() => openSheet({ kind: "dance", editDance: d })}
                    onDelete={() => deleteDanceMutation.mutate(d.id)}
                    onOpenDetail={onOpenDance}
                  />
                ))}
              </div>
              {!danceQuery && filteredDances.length > 7 ? (
                <button
                  type="button"
                  className="fold-more-btn"
                  aria-expanded={danceExpanded}
                  onClick={() => setDanceExpanded((v) => !v)}
                >
                  {danceExpanded ? "收起跳舞记录 ▴" : `展开更多（还有 ${filteredDances.length - 7} 条）▾`}
                </button>
              ) : null}
            </>
          )}
        </div>
      </section>
      <p className="foot-note hand">跳过的每一天，都亮着呢。</p>
    </div>
  );
}

// ---------- 表单面板 ----------
function StarRow({
  value,
  onChange,
  idPrefix,
}: {
  value: number;
  onChange: (n: number) => void;
  idPrefix: string;
}) {
  const haptic = useContext(HapticContext);
  return (
    <div className="star-row show" role="group" aria-label="打星">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          id={`${idPrefix}-${n}`}
          aria-label={`${n} 星`}
          aria-pressed={value === n}
          className={n <= value ? "lit" : undefined}
          onClick={() => { if (n !== value) haptic("selection"); onChange(n); }}
        >
          ★
        </button>
      ))}
    </div>
  );
}

async function fileToPhoto(file: File): Promise<{ b64: string; type: string; preview: string }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 800 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const c2d = canvas.getContext("2d");
  if (!c2d) throw new Error("canvas unavailable");
  c2d.drawImage(bmp, 0, 0, w, h);
  const url = canvas.toDataURL("image/jpeg", 0.8);
  return { b64: url.split(",")[1] ?? "", type: "image/jpeg", preview: url };
}

type DraftPhoto = { b64: string; type: string; preview: string };
const MAX_FORM_PHOTOS = 6;
const MAX_FORM_DISHES = 12;

function PhotoMultiPicker({
  inputId,
  keptPhotos,
  newPhotos,
  onRemoveKept,
  onRemoveNew,
  onAddPhotos,
  showToast,
}: {
  inputId: string;
  keptPhotos: string[];
  newPhotos: DraftPhoto[];
  onRemoveKept: (index: number) => void;
  onRemoveNew: (index: number) => void;
  onAddPhotos: (added: DraftPhoto[]) => void;
  showToast: (m: string) => void;
}) {
  const total = keptPhotos.length + newPhotos.length;
  const remaining = Math.max(0, MAX_FORM_PHOTOS - total);
  return (
    <div className="photo-grid">
      {keptPhotos.map((url, i) => (
        <div key={`k-${i}-${url}`} className="photo-grid-thumb">
          <img src={url} alt={`已保存的第${i + 1}张照片`} />
          <button
            type="button"
            className="photo-grid-remove"
            aria-label={`去掉第${i + 1}张照片`}
            onClick={() => onRemoveKept(i)}
          >
            ×
          </button>
        </div>
      ))}
      {newPhotos.map((p, i) => (
        <div key={`n-${i}`} className="photo-grid-thumb">
          <img src={p.preview} alt={`新选的第${i + 1}张照片预览`} />
          <button
            type="button"
            className="photo-grid-remove"
            aria-label={`去掉新选的第${i + 1}张照片`}
            onClick={() => onRemoveNew(i)}
          >
            ×
          </button>
        </div>
      ))}
      {remaining > 0 ? (
        <label className="photo-grid-thumb add" htmlFor={inputId} aria-label={`添加照片，还能选${remaining}张`}>
          ＋
          <input
            id={inputId}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []).slice(0, remaining);
              e.target.value = "";
              if (files.length === 0) return;
              void Promise.allSettled(files.map(fileToPhoto)).then((results) => {
                const ok = results
                  .filter((r): r is PromiseFulfilledResult<DraftPhoto> => r.status === "fulfilled")
                  .map((r) => r.value);
                if (ok.length < results.length) showToast("有照片读不出来，已跳过");
                if (ok.length > 0) onAddPhotos(ok);
              });
            }}
          />
        </label>
      ) : null}
    </div>
  );
}

const DEFAULT_FOOD_CATS = CATS.slice(0, 12);

function ShopForm({
  data,
  title,
  hint,
  wish,
  initName,
  initCity,
  initProv,
  initNote,
  editShop,
  onSaved,
  setDirty,
  showToast,
  showCelebrate,
}: {
  data: State;
  title: string;
  hint: string;
  wish?: Wish;
  initName?: string;
  initCity?: string;
  initProv?: string;
  initNote?: string;
  editShop?: Shop;
  onSaved: () => void;
  setDirty: (d: boolean) => void;
  showToast: (m: string) => void;
  showCelebrate: (m: string) => void;
}) {
  const haptic = useContext(HapticContext);
  const queryClient = useQueryClient();
  const openMap = useContext(MapPlaceContext)!;
  const initialPlace = editShop ?? wish;
  const { place, setPlace, setDefaultCity, dirty: placeDirty } = useFormPlace({
    name: editShop?.name ?? initName ?? "",
    city: initialPlace ? cityOf(initialPlace) || initialPlace.city : initCity ?? "",
    address: initialPlace?.address ?? "",
    province: initialPlace?.prov || initProv,
  });
  const { name, city, address, province } = place;
  const initialCat = editShop?.cat ?? "";
  const [stars, setStars] = useState(editShop?.stars ?? 0);
  const [moreOpen, setMoreOpen] = useState(!!editShop);
  const [cat, setCat] = useState(initialCat);
  const [catQuery, setCatQuery] = useState("");
  const [allCatsOpen, setAllCatsOpen] = useState(
    () => Boolean(initialCat && !DEFAULT_FOOD_CATS.some((c) => c.key === initialCat)),
  );
  const [date, setDate] = useState(editShop?.date ?? todayIso());
  const [note, setNote] = useState(editShop?.note ?? initNote ?? "");
  const [dishes, setDishes] = useState<string[]>(() => editShop?.dishes ?? []);
  const [dishDraft, setDishDraft] = useState("");
  const [keptPhotos, setKeptPhotos] = useState<string[]>(() => editShop?.photoUrls ?? []);
  const [newPhotos, setNewPhotos] = useState<DraftPhoto[]>([]);
  const [needProv, setNeedProv] = useState(false);
  const [customProvName, setCustomProvName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const initialDishes = editShop?.dishes ?? [];
    const dishesDirty =
      dishes.length !== initialDishes.length || dishes.some((d, i) => d !== initialDishes[i]);
    const initialPhotos = editShop?.photoUrls ?? [];
    const photosDirty =
      keptPhotos.length !== initialPhotos.length ||
      keptPhotos.some((u, i) => u !== initialPhotos[i]) ||
      newPhotos.length > 0;
    setDirty(
      placeDirty ||
        stars !== (editShop?.stars ?? 0) ||
        cat !== initialCat ||
        date !== (editShop?.date ?? todayIso()) ||
        note.trim() !== (editShop?.note ?? initNote ?? "").trim() ||
        Boolean(customProvName.trim()) ||
        dishesDirty ||
        photosDirty,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeDirty, stars, cat, date, note, customProvName, dishes, keptPhotos, newPhotos]);

  const knownCities = useMemo(() => {
    const out: string[] = [];
    for (const entry of [...data.shops, ...data.wishlist]) {
      const name = cityOf(entry);
      if (name && !out.includes(name)) out.push(name);
    }
    return out.slice(0, 10);
  }, [data]);

  const addCustomProvMutation = useMutation({
    mutationFn: (args: Parameters<typeof api.addCustomProv>[0]) => api.addCustomProv(args),
  });
  const addShopMutation = useMutation({
    mutationFn: (args: Parameters<typeof api.addShop>[0]) => api.addShop(args),
    onSuccess: (res) => {
      haptic("success");
      queryClient.invalidateQueries({ queryKey: ["state"] });
      if (res.milestone) showCelebrate(res.milestone);
      else showToast(wish ? "吃过啦，记下来了" : "记好啦");
      onSaved();
    },
    onError: () => setError("没存上，再试一次呀"),
  });
  // 修复已知问题#4：新增 updateShop 调用，店铺详情可以编辑，而不只能删除。
  const updateShopMutation = useMutation({
    mutationFn: (args: Parameters<typeof api.updateShop>[0]) => api.updateShop(args),
    onSuccess: () => {
      haptic("success");
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("改好啦");
      onSaved();
    },
    onError: () => setError("没存上，再试一次呀"),
  });

  const future = date > todayIso();
  const saving = addShopMutation.isPending || updateShopMutation.isPending;
  const searchingCats = Boolean(catQuery.trim());
  const visibleCats = searchingCats ? filterFoodCats(catQuery) : allCatsOpen ? CATS : DEFAULT_FOOD_CATS;

  const pickCat = (key: string) => {
    setCat(key);
    setError(null);
    if (!DEFAULT_FOOD_CATS.some((c) => c.key === key)) setAllCatsOpen(true);
  };

  const saveWithProv = async (provKey: string) => {
    const uploaded = newPhotos.map((p) => ({ base64: p.b64, type: p.type }));
    if (editShop) {
      updateShopMutation.mutate({
        id: editShop.id,
        name: name.trim(),
        prov: provKey,
        city: normCity(city),
        address: address.trim(),
        cat,
        stars,
        date,
        note: note.trim(),
        dishes,
        keptPhotoUrls: keptPhotos,
        newPhotos: uploaded,
      });
      return;
    }
    addShopMutation.mutate({
      name: name.trim(),
      prov: provKey,
      city: normCity(city),
      address: address.trim(),
      cat,
      stars,
      date,
      note: note.trim(),
      dishes,
      photos: uploaded,
      wishId: wish?.id,
    });
  };

  const submit = () => {
    if (!name.trim()) {
      setError("先写下店名呀");
      return;
    }
    if (!normCity(city)) {
      setError(city.trim() ? "城市填地级市，区和街道可以写进地址" : "再写下城市呀");
      return;
    }
    if (!cat) {
      setError("选一个美食种类呀");
      return;
    }
    setError(null);
    const normalized = normCity(city);
    const guess = province ?? CITY_PROV[normalized];
    if (guess) {
      void saveWithProv(guess);
      return;
    }
    setNeedProv(true);
    showToast("再选一下省份就存好啦");
  };

  const saveCustomProv = async () => {
    const short = customProvName.trim().replace(/(省|市|自治区|特别行政区)$/, "");
    if (!short) {
      setError("先填个省份名呀");
      return;
    }
    const known = PROVINCES.find((p) => p.short === short);
    if (known) {
      void saveWithProv(known.key);
      return;
    }
    const key = `c_${Date.now()}`;
    await addCustomProvMutation.mutateAsync({ key, short, full: short });
    void saveWithProv(key);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h3 className="hand">{title}</h3>
      <p className="sheet-hint">{hint}</p>

      <LocationFields prefix="shop" kind="shop" place={place} recentCities={knownCities}
        openMap={openMap} showToast={showToast} setDefaultCity={setDefaultCity}
        change={(next) => { setPlace(next); setError(null); if (next.city !== city) setNeedProv(false); }} />

      <span className="f-label">星星</span>
      <StarRow value={stars} onChange={setStars} idPrefix="fStar" />

      <span id="fCatLabel" className="f-label">品类 <span className="req-dot" aria-hidden="true">*</span><span className="f-label-sub">必选</span></span>
      <input
        id="fCatSearch"
        type="search"
        className="cat-search-input"
        aria-label="搜品类"
        placeholder="搜品类，如：烧腊、肠粉、烤肉、甜品…"
        value={catQuery}
        onChange={(e) => setCatQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) e.preventDefault();
        }}
      />
      {visibleCats.length > 0 ? (
        <div className="cat-grid" role="group" aria-labelledby="fCatLabel">
          {visibleCats.map((c) => (
            <button
              key={c.key}
              type="button"
              className={`cat-btn${cat === c.key ? " on" : ""}`}
              aria-pressed={cat === c.key}
              aria-label={`品类：${c.name}`}
              onClick={() => pickCat(c.key)}
            >
              <img src={c.img} alt="" />
              {c.name}
            </button>
          ))}
        </div>
      ) : (
        <div>
          <p className="cat-search-empty" role="status">没找到匹配的品类，试试换个词，或者选「其他」。</p>
          <button
            type="button"
            className="f-chip"
            onClick={() => {
              setCatQuery("");
              pickCat("other");
            }}
          >
            选「其他」
          </button>
        </div>
      )}
      {!searchingCats ? (
        <button
          type="button"
          className="fold-more-btn"
          aria-expanded={allCatsOpen}
          onClick={() => setAllCatsOpen((v) => !v)}
        >
          {allCatsOpen ? "收起更多品类 ▴" : `展开全部品类（共 ${CATS.length} 种）▾`}
        </button>
      ) : null}

      <button
        type="button"
        className={`more-toggle${moreOpen ? " open" : ""}`}
        aria-expanded={moreOpen}
        onClick={() => setMoreOpen((v) => !v)}
      >
        更多：日期、备注、菜品、照片 <span className="chev">▾</span>
      </button>
      {moreOpen ? (
        <div>
          <label className="f-label" htmlFor="fDate">
            日期
          </label>
          <input id="fDate" type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
          {future ? (
            <p className="future-note" role="status">
              这天还没到呢——存是能存，它要等日子到了才会在时间线里露面。
            </p>
          ) : null}
          <label className="f-label" htmlFor="fNote">
            小备注（可不写）
          </label>
          <input
            id="fNote"
            type="text"
            placeholder="比如：排队二十分钟，值得"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <span className="f-label">推荐菜（最多 {MAX_FORM_DISHES} 道）</span>
          {dishes.length > 0 ? (
            <div className="dish-chips">
              {dishes.map((d, i) => (
                <span key={`${i}-${d}`} className="dish-chip">
                  {d}
                  <button
                    type="button"
                    aria-label={`删掉${d}`}
                    onClick={() => setDishes((prev) => prev.filter((_, idx) => idx !== i))}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          {dishes.length < MAX_FORM_DISHES ? (
            <div className="dish-input-row">
              <input
                id="fDishes"
                type="text"
                placeholder="记一道喜欢的菜，回车或点右边添加"
                value={dishDraft}
                onChange={(e) => setDishDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const v = dishDraft.trim().slice(0, 30);
                    if (v && dishes.length < MAX_FORM_DISHES) {
                      setDishes((prev) => [...prev, v]);
                      setDishDraft("");
                    }
                  }
                }}
              />
              <button
                type="button"
                className="dish-chip dish-chip-add"
                onClick={() => {
                  const v = dishDraft.trim().slice(0, 30);
                  if (!v) return;
                  if (dishes.length < MAX_FORM_DISHES) {
                    setDishes((prev) => [...prev, v]);
                    setDishDraft("");
                  }
                }}
              >
                ＋ 加一道菜
              </button>
            </div>
          ) : null}
          <span className="f-label">美食照片（可选，点详情才看，最多 {MAX_FORM_PHOTOS} 张）</span>
          <PhotoMultiPicker
            inputId="fPhotos"
            keptPhotos={keptPhotos}
            newPhotos={newPhotos}
            onRemoveKept={(i) => setKeptPhotos((prev) => prev.filter((_, idx) => idx !== i))}
            onRemoveNew={(i) => setNewPhotos((prev) => prev.filter((_, idx) => idx !== i))}
            onAddPhotos={(added) => setNewPhotos((prev) => [...prev, ...added].slice(0, MAX_FORM_PHOTOS - keptPhotos.length))}
            showToast={showToast}
          />
        </div>
      ) : null}

      {needProv ? (
        <div className="prov-pick">
          <div className="f-label prov-pick-warn">还没存好：选一下省份就记好啦</div>
          <div className="f-chips">
            {PROVINCES.map((p) => (
              <button key={p.key} type="button" className="f-chip" onClick={() => void saveWithProv(p.key)}>
                {p.short}
              </button>
            ))}
            {data.customProvs.map((p) => (
              <button key={p.key} type="button" className="f-chip" onClick={() => void saveWithProv(p.key)}>
                {p.short}
              </button>
            ))}
          </div>
          <input
            type="text"
            placeholder="或者填省份名，如：福建"
            style={{ marginTop: 10 }}
            value={customProvName}
            onChange={(e) => { setDirty(true); setCustomProvName(e.target.value); }}
            aria-label="或者填省份名"
          />
          <button type="button" className="prov-custom-btn" onClick={() => void saveCustomProv()}>
            就这个省，存吧
          </button>
        </div>
      ) : null}

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="sheet-done" disabled={saving}>
        {needProv ? "选好省份，就记好啦" : editShop ? "改好啦" : "记好啦"}
      </button>
    </form>
  );
}

function WishForm({
  editWish,
  onSaved,
  setDirty,
  showToast,
}: {
  editWish?: Wish;
  onSaved: () => void;
  setDirty: (d: boolean) => void;
  showToast: (m: string) => void;
}) {
  const haptic = useContext(HapticContext);
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const openMap = useContext(MapPlaceContext)!;
  const { place, setPlace, setDefaultCity, dirty: placeDirty } = useFormPlace({
    name: editWish?.name ?? "",
    city: editWish ? cityOf(editWish) || editWish.city : "",
    address: editWish?.address ?? "",
    province: editWish?.prov,
  });
  const { name, city, address, province } = place;
  const [note, setNote] = useState(editWish?.note ?? "");
  const [moreOpen, setMoreOpen] = useState(!!editWish);
  const [needProv, setNeedProv] = useState(false);
  const [customProvName, setCustomProvName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDirty(
      placeDirty ||
        Boolean(customProvName.trim()) ||
        note.trim() !== (editWish?.note ?? "").trim(),
    );
  }, [placeDirty, note, customProvName, setDirty, editWish]);

  const knownCities = useMemo(() => {
    const out: string[] = [];
    const d = state.data;
    if (d) {
      for (const entry of [...d.shops, ...d.wishlist]) {
        const name = cityOf(entry);
        if (name && !out.includes(name)) out.push(name);
      }
    }
    return out.slice(0, 10);
  }, [state.data]);

  const addCustomProvMutation = useMutation({
    mutationFn: (args: Parameters<typeof api.addCustomProv>[0]) => api.addCustomProv(args),
  });
  const addMut = useMutation({
    mutationFn: (args: Parameters<typeof api.addWish>[0]) => api.addWish(args),
    onSuccess: () => {
      haptic("success");
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast(`加进想吃清单啦 · ${normCity(city)}`);
      onSaved();
    },
    onError: () => setError("没存上，再试一次呀"),
  });
  const updateMut = useMutation({
    mutationFn: (args: Parameters<typeof api.updateWish>[0]) => api.updateWish(args),
    onSuccess: () => {
      haptic("success");
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("改好啦");
      onSaved();
    },
    onError: () => setError("没存上，再试一次呀"),
  });
  const mut = editWish ? updateMut : addMut;

  const saveWithProv = (provKey: string) => {
    if (editWish) {
      updateMut.mutate({ id: editWish.id, name: name.trim(), city: normCity(city), address: address.trim(), prov: provKey, note: note.trim() });
    } else {
      addMut.mutate({ name: name.trim(), city: normCity(city), address: address.trim(), prov: provKey, note: note.trim() });
    }
  };
  const saveCustomProv = async () => {
    const short = customProvName.trim().replace(/(省|市|自治区|特别行政区)$/, "");
    if (!short) {
      setError("先填个省份名呀");
      return;
    }
    const known = PROVINCES.find((pp) => pp.short === short);
    if (known) {
      saveWithProv(known.key);
      return;
    }
    const key = `c_${Date.now()}`;
    await addCustomProvMutation.mutateAsync({ key, short, full: short });
    saveWithProv(key);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) {
          setError("先写下店名呀");
          return;
        }
        if (!normCity(city)) {
          setError(city.trim() ? "城市填地级市，区和街道可以写进地址" : "再写下城市呀");
          return;
        }
        setError(null);
        const guess = province ?? CITY_PROV[normCity(city)];
        if (!guess) {
          setNeedProv(true);
          showToast("再选一下省份就存好啦");
          return;
        }
        saveWithProv(guess);
      }}
    >
      <h3 className="hand">{editWish ? "改一改" : "想吃一家"}</h3>
      <p className="sheet-hint">{editWish ? "把记错的地方改过来就好。" : "先记下来，吃到了再划掉它。"}</p>
      <LocationFields prefix="wish" kind="shop" place={place} recentCities={knownCities}
        openMap={openMap} showToast={showToast} setDefaultCity={setDefaultCity}
        change={(next) => { setPlace(next); setError(null); if (next.city !== city) setNeedProv(false); }} />
      <button
        type="button"
        className={`more-toggle${moreOpen ? " open" : ""}`}
        aria-expanded={moreOpen}
        onClick={() => setMoreOpen((v) => !v)}
      >
        更多：备注 <span className="chev">▾</span>
      </button>
      {moreOpen ? (
        <div>
          <label className="f-label" htmlFor="wNote">
            备注（可留空）
          </label>
          <input
            id="wNote"
            type="text"
            placeholder="一句小备注，可留空"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      ) : null}
      {needProv ? (
        <div className="prov-pick">
          <div className="f-label prov-pick-warn">还没存好：选一下省份就加进清单啦</div>
          <div className="f-chips">
            {PROVINCES.map((pp) => (
              <button key={pp.key} type="button" className="f-chip" onClick={() => saveWithProv(pp.key)}>
                {pp.short}
              </button>
            ))}
            {(state.data?.customProvs ?? []).map((pp) => (
              <button key={pp.key} type="button" className="f-chip" onClick={() => saveWithProv(pp.key)}>
                {pp.short}
              </button>
            ))}
          </div>
          <input
            type="text"
            placeholder="或者填省份名，如：福建"
            style={{ marginTop: 10 }}
            value={customProvName}
            onChange={(e) => { setDirty(true); setCustomProvName(e.target.value); }}
            aria-label="或者填省份名"
          />
          <button type="button" className="prov-custom-btn" onClick={() => void saveCustomProv()}>
            就这个省，存吧
          </button>
        </div>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="sheet-done" disabled={mut.isPending}>
        {needProv ? "选好省份，就加进清单" : editWish ? "改好啦" : "加进清单"}
      </button>
    </form>
  );
}

const defaultDanceStyle = "编舞";
const defaultDanceMinutes = 120;

function DanceForm({
  editDance,
  onSaved,
  setDirty,
  showToast,
}: {
  editDance?: Dance;
  onSaved: () => void;
  setDirty: (d: boolean) => void;
  showToast: (m: string) => void;
}) {
  const haptic = useContext(HapticContext);
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const openMap = useContext(MapPlaceContext)!;
  const { place, setPlace, setDefaultCity, dirty: placeDirty } = useFormPlace({
    name: editDance?.studio ?? "",
    city: editDance ? normCity(editDance.city) || editDance.city : "",
    address: editDance?.address ?? "",
  });
  const { name: studio, city, address } = place;
  const [style, setStyle] = useState(editDance?.style || defaultDanceStyle);
  const [minutes, setMinutes] = useState(editDance?.minutes ?? defaultDanceMinutes);
  const [initialDate] = useState(() => editDance?.date ?? todayIso());
  const [date, setDate] = useState(initialDate);
  const [timeText, setTimeText] = useState(editDance?.timeText ?? "");
  const [note, setNote] = useState(editDance?.note ?? "");
  const [keptPhotos, setKeptPhotos] = useState<string[]>(() => editDance?.photoUrls ?? []);
  const [newPhotos, setNewPhotos] = useState<DraftPhoto[]>([]);
  const [moreOpen, setMoreOpen] = useState(!!editDance);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const initialPhotos = editDance?.photoUrls ?? [];
    const photosDirty =
      keptPhotos.length !== initialPhotos.length ||
      keptPhotos.some((u, i) => u !== initialPhotos[i]) ||
      newPhotos.length > 0;
    setDirty(
      placeDirty ||
        style !== (editDance?.style || defaultDanceStyle) ||
        minutes !== (editDance?.minutes ?? defaultDanceMinutes) ||
        date !== initialDate ||
        timeText.trim() !== (editDance?.timeText ?? "").trim() ||
        note.trim() !== (editDance?.note ?? "").trim() ||
        photosDirty,
    );
  }, [placeDirty, style, minutes, date, initialDate, timeText, note, keptPhotos, newPhotos, setDirty, editDance]);

  const studios = useMemo(
    () => [...new Set((state.data?.dances ?? []).map((d) => d.studio).filter(Boolean))].slice(0, 6),
    [state.data],
  );

  const recentCities = useMemo(
    () => [...new Set((state.data?.dances ?? []).map((d) => normCity(d.city)).filter(Boolean))].slice(0, 8),
    [state.data],
  );

  const addMut = useMutation({
    mutationFn: (args: Parameters<typeof api.addDance>[0]) => api.addDance(args),
    onSuccess: () => {
      haptic("success");
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("记好啦，今天也辛苦咯");
      onSaved();
    },
    onError: () => setError("没存上，再试一次呀"),
  });
  const updateMut = useMutation({
    mutationFn: (args: Parameters<typeof api.updateDance>[0]) => api.updateDance(args),
    onSuccess: () => {
      haptic("success");
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("改好啦");
      onSaved();
    },
    onError: () => setError("没存上，再试一次呀"),
  });
  const mut = editDance ? updateMut : addMut;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!date) {
          setError("选一下日期呀");
          return;
        }
        if (city.trim() && !normCity(city)) {
          setError("城市填地级市，区和街道可以写进地址");
          return;
        }
        const uploaded = newPhotos.map((p) => ({ base64: p.b64, type: p.type }));
        if (editDance) {
          updateMut.mutate({
            id: editDance.id,
            date,
            minutes,
            studio: studio.trim(),
            city: normCity(city),
            address: address.trim(),
            style,
            timeText: timeText.trim(),
            note: note.trim(),
            keptPhotoUrls: keptPhotos,
            newPhotos: uploaded,
          });
        } else {
          addMut.mutate({
            date,
            minutes,
            studio: studio.trim(),
            city: normCity(city),
            address: address.trim(),
            style,
            timeText: timeText.trim(),
            note: note.trim(),
            photos: uploaded,
          });
        }
      }}
    >
      <h3 className="hand">{editDance ? "改一改" : "记一次跳舞"}</h3>
      <p className="sheet-hint">{editDance ? "把记错的地方改过来就好。" : "舞房、舞种都给你备好啦，点两下就行。"}</p>
      <LocationFields prefix="dance" kind="dance" place={place} recentNames={studios} recentCities={recentCities}
        openMap={openMap} showToast={showToast} setDefaultCity={setDefaultCity}
        change={(next) => { setPlace(next); setError(null); }} />
      <span className="f-label">舞种</span>
      <div className="f-chips" role="group" aria-label="选舞种" style={{ marginTop: 0 }}>
        {DANCE_STYLES.map((s) => (
          <button
            key={s}
            type="button"
            className={`f-chip${style === s ? " on" : ""}`}
            aria-pressed={style === s}
            onClick={() => { if (s !== style) { setDirty(true); setStyle(s); } }}
          >
            {s}
          </button>
        ))}
      </div>
      <span className="f-label">跳了多久</span>
      <div className="f-chips" role="group" aria-label="跳了多久" style={{ marginTop: 0 }}>
        {DANCE_DURATIONS.map((d) => (
          <button
            key={d.minutes}
            type="button"
            className={`f-chip${minutes === d.minutes ? " on" : ""}`}
            aria-pressed={minutes === d.minutes}
            onClick={() => { if (d.minutes !== minutes) { setDirty(true); setMinutes(d.minutes); } }}
          >
            {d.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className={`more-toggle${moreOpen ? " open" : ""}`}
        aria-expanded={moreOpen}
        onClick={() => setMoreOpen((v) => !v)}
      >
        更多：日期、时间、照片 <span className="chev">▾</span>
      </button>
      {moreOpen ? (
        <div>
          <label className="f-label" htmlFor="dDate">
            日期
          </label>
          <input id="dDate" type="date" value={date} max={todayIso()} onChange={(e) => { setDirty(true); setDate(e.target.value); }} />
          <label className="f-label" htmlFor="dTime">
            时间段（可不写）
          </label>
          <input
            id="dTime"
            type="text"
            placeholder="20:00–22:00"
            value={timeText}
            onChange={(e) => setTimeText(e.target.value)}
          />
          <label className="f-label" htmlFor="dNote">
            小备注（可不写）
          </label>
          <input
            id="dNote"
            type="text"
            placeholder="今天练了啥"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <span className="f-label">练舞照片（可选，点详情才看，最多 {MAX_FORM_PHOTOS} 张）</span>
          <PhotoMultiPicker
            inputId="dPhotos"
            keptPhotos={keptPhotos}
            newPhotos={newPhotos}
            onRemoveKept={(i) => setKeptPhotos((prev) => prev.filter((_, idx) => idx !== i))}
            onRemoveNew={(i) => setNewPhotos((prev) => prev.filter((_, idx) => idx !== i))}
            onAddPhotos={(added) => setNewPhotos((prev) => [...prev, ...added].slice(0, MAX_FORM_PHOTOS - keptPhotos.length))}
            showToast={showToast}
          />
        </div>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="sheet-done" disabled={mut.isPending}>
        {editDance ? "改好啦" : "记好啦"}
      </button>
    </form>
  );
}

function MoodForm({
  editMood,
  onSaved,
  setDirty,
  showToast,
}: {
  editMood?: Mood;
  onSaved: () => void;
  setDirty: (d: boolean) => void;
  showToast: (m: string) => void;
}) {
  const haptic = useContext(HapticContext);
  const queryClient = useQueryClient();
  const [word, setWord] = useState<string | null>(editMood?.word ?? null);
  const [note, setNote] = useState(editMood?.note ?? "");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDirty(word !== (editMood?.word ?? null) || note.trim() !== (editMood?.note ?? "").trim());
  }, [word, note, setDirty, editMood]);
  const addMut = useMutation({
    mutationFn: (args: Parameters<typeof api.addMood>[0]) => api.addMood(args),
    onSuccess: () => {
      haptic("success");
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("收好啦，今天也辛苦咯");
      onSaved();
    },
    onError: () => setError("没存上，再试一次呀"),
  });
  const updateMut = useMutation({
    mutationFn: (args: Parameters<typeof api.updateMood>[0]) => api.updateMood(args),
    onSuccess: () => {
      haptic("success");
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("改好啦");
      onSaved();
    },
    onError: () => setError("没存上，再试一次呀"),
  });
  const mut = editMood ? updateMut : addMut;
  const pickedFace = MOOD_FACES.find((f) => f.word === word);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!word) {
          setError("先点一颗小橙呀");
          return;
        }
        if (editMood) {
          updateMut.mutate({ id: editMood.id, date: editMood.date, word, note: note.trim() });
        } else {
          addMut.mutate({ date: todayIso(), word, note: note.trim() });
        }
      }}
    >
      <h3 className="hand">{editMood ? "改一改" : "补一句心情"}</h3>
      <p className="sheet-hint">{editMood ? "把记错的地方改过来就好。" : "想写就写一句，不写也成。"}</p>
      <div className="mood-pick-row" role="group" aria-label="选心情">
        {MOOD_FACES.map((f) => (
          <button
            key={f.word}
            type="button"
            className={`mood-btn${word === f.word ? " picked" : ""}`}
            aria-label={`心情：${f.word}`}
            aria-pressed={word === f.word}
            onClick={() => { if (word !== f.word) haptic("selection"); setWord(f.word); }}
          >
            <img className="blend" src={f.img} alt={f.word} />
          </button>
        ))}
      </div>
      <p className="mood-pick-word" role="status">
        {pickedFace ? (
          <>
            今天是 <b>{pickedFace.word}</b> 的一颗小橙。
          </>
        ) : (
          "点一颗今天的小橙"
        )}
      </p>
      <label className="f-label" htmlFor="mNote">
        一句话（可留空）
      </label>
      <input
        id="mNote"
        type="text"
        placeholder="一句话，可留空"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="sheet-done" disabled={mut.isPending}>
        {editMood ? "改好啦" : "记好啦"}
      </button>
    </form>
  );
}

// ---------- 卡片放大查看 ----------
function CardViewer({
  card,
  close,
  showToast,
  covered,
}: {
  card: Card;
  close: () => void;
  showToast: (m: string) => void;
  covered: boolean;
}) {
  const haptic = useContext(HapticContext);
  const queryClient = useQueryClient();
  const [flipped, setFlipped] = useState(false);
  const [armed, setArmed] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const focus = useLayerFocus(covered, () => closeButton.current);
  const del = useMutation({
    mutationFn: () => api.deleteCard({ id: card.id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("这张卡删掉啦");
      close();
    },
  });
  const face = CARD_POOL[card.faceIndex];
  const caption =
    `${cardDateText(card.iso)} · ${card.name}` +
    (card.tags.length ? ` · ${card.tags.join("、")}` : "") +
    (card.moodWord ? ` · 那天是${card.moodWord}的` : "");
  return (
    <div {...focus} className="viewer" role="dialog" aria-modal="true" aria-label={card.name} inert={covered} onClick={close}
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.stopPropagation(); close(); }
      }}>
      <div
        className={`viewer-flip${flipped ? " flipped" : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          haptic("light");
          setFlipped((v) => !v);
        }}
      >
        <div className="viewer-inner">
          <div className="viewer-face front">
            <img className="cardface" src={face?.img} alt={`卡片：${card.name}`} />
          </div>
          <div className="viewer-face back">
            {card.moodWord ? (
              <MoodBackFace
                moodWord={card.moodWord}
                date={card.iso}
              />
            ) : (
              <div className="viewer-back-generic">
                <img className="cardface" src={cardBack} alt="卡背：Orange Days 小橙子" />
                <span className="vbg-tag">
                  {cardDateText(card.iso)} · {card.name}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="viewer-cap">
        <div>
          {caption}
          {card.isSeed ? " · 示例" : ""}
        </div>
        <div className="vc-hint">
          {card.moodWord ? "点卡片翻个面，背面是那天的心情" : "点卡片翻个面看看"}
        </div>
      </div>
      <button type="button" ref={closeButton} className="viewer-close" onClick={(e) => { e.stopPropagation(); haptic("light"); close(); }}>
        收回盒子
      </button>
      <button
        type="button"
        className={`viewer-del${armed ? " armed" : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          if (armed) del.mutate();
          else setArmed(true);
        }}
      >
        {armed ? "再点一次，真的删掉这张卡" : "删除这张卡"}
      </button>
    </div>
  );
}
