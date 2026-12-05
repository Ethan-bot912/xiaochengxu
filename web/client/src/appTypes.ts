import type { api, ApiRequest, ApiResponse } from "./api";
import { DOW_NAMES, MUNICIPALITY_NAMES } from "./data";
import { normalizeCity as normCity } from "./places";

export type State = ApiResponse<typeof api, "getState">;
export type Shop = State["shops"][number];
export type Wish = State["wishlist"][number];
export type Card = State["cards"][number];
export type TodayDraw = NonNullable<State["todayDraw"]>;
export type Dance = State["dances"][number];
export type Mood = State["moods"][number];
export type MapRequest = ApiRequest<typeof api, "openExternalMap">;
export const HAPTIC_PREF = "xcx.haptics";

export function loadHapticPreference() {
  try {
    return localStorage.getItem(HAPTIC_PREF) !== "off";
  } catch (error) {
    console.warn("触感偏好读取失败", error);
    return true;
  }
}

export function scrollToPageTop() {
  document.querySelector("[data-generated-space-root]")?.scrollTo({ top: 0, behavior: "instant" });
}

export type Tab = "home" | "map" | "timeline" | "dance";
export type Sheet =
  | { kind: "shop"; title: string; hint: string; wish?: Wish; name?: string; city?: string; prov?: string; note?: string; editShop?: Shop }
  | { kind: "wish"; editWish?: Wish }
  | { kind: "dance"; editDance?: Dance }
  | { kind: "mood"; editMood?: Mood };

// ---------- 日期工具（本地日期字符串 YYYY-MM-DD） ----------
export function p2(n: number) {
  return String(n).padStart(2, "0");
}
export function isoOf(d: Date) {
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}
export function todayIso() {
  return isoOf(new Date());
}
export function parseIso(iso: string) {
  const [y = 1970, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
export function fmtMD(iso: string) {
  const dt = parseIso(iso);
  return `${dt.getMonth() + 1} 月 ${dt.getDate()} 日`;
}
/** 卡面日期：M 月 D 日 · 周X（原版 cardDateText 的格式） */
export function cardDateText(iso: string) {
  const dt = parseIso(iso);
  return `${dt.getMonth() + 1} 月 ${dt.getDate()} 日 · 周${DOW_NAMES[dt.getDay()]}`;
}
/** 首页顶部日期：M 月 D 日 · 星期X */
export function headerDateText(d: Date) {
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${DOW_NAMES[d.getDay()]}`;
}
export function greeting(d: Date) {
  const h = d.getHours();
  if (h < 5) return "夜深啦，今天也慢慢来～";
  if (h < 9) return "早上好呀，今天也慢慢来～";
  if (h < 12) return "上午好呀，今天也慢慢来～";
  if (h < 14) return "中午好呀，今天也慢慢来～";
  if (h < 18) return "下午好呀，今天也慢慢来～";
  return "晚上好呀，今天也慢慢来～";
}
export function levelOf(minutes: number) {
  if (minutes <= 0) return 0;
  if (minutes <= 30) return 1;
  if (minutes <= 60) return 2;
  if (minutes <= 90) return 3;
  return 4;
}
export const LEVEL_TEXT = ["没跳", "跳了 30 分", "跳了 1 小时", "跳了 1.5 小时", "跳了 2 小时"];
export const SCALE_TEXT = ["0", "30分", "1小时", "1.5小时", "2小时+"];
export const SCALE_BG = ["#f6ead2", "#fbdcae", "#f8bd76", "#ff8b35", "#e56f1f"];
export function durText(minutes: number) {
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
export function buildWeeks(dances: Dance[], weekCount: number, endingAt = new Date()) {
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
export function cityOf(place: { city: string; prov: string }) {
  return place.city ? MUNICIPALITY_NAMES[place.prov] ?? normCity(place.city) : "";
}
