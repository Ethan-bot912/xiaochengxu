// 点亮路线卡片：根据真实「吃过」与「想吃」记录动态生成最多 5 个城市节点的
// 手绘风格足迹路线图。纯计算部分（buildLitRouteNodes / pickNextWishCity）
// 单独导出，方便无渲染环境下做单元测试。
import { useEffect, useMemo, useState } from "react";

export type LitRouteCity = {
  city: string;
  prov: string;
  litCount: number;
  wishCount: number;
  status: "lit" | "wish";
};

type RouteRecord = { id: number; city: string; prov: string; createdAt?: number };

type Agg = { count: number; prov: string; last: number };

function aggregate(
  records: RouteRecord[],
  provOf: (city: string, fallbackProv?: string) => string
): Map<string, Agg> {
  const map = new Map<string, Agg>();
  for (const r of records) {
    const prov = provOf(r.city, r.prov);
    const ts = r.createdAt ?? 0;
    const cur = map.get(r.city);
    if (cur) {
      cur.count += 1;
      if (ts > cur.last) cur.last = ts;
    } else {
      map.set(r.city, { count: 1, prov, last: ts });
    }
  }
  return map;
}

function byRecency(a: [string, Agg], b: [string, Agg]): number {
  if (b[1].last !== a[1].last) return b[1].last - a[1].last;
  if (b[1].count !== a[1].count) return b[1].count - a[1].count;
  return a[0].localeCompare(b[0]);
}

/**
 * 汇总「吃过」与「想吃」记录，生成最多 5 个城市节点：
 * 先放吃过的城市（按最近记录、再按店铺数排序），再补想吃但还没吃过的城市，
 * 合计不超过 5 个，保证卡片清爽。
 */
export function buildLitRouteNodes(
  shops: RouteRecord[],
  wishlist: RouteRecord[],
  provOf: (city: string, fallbackProv?: string) => string
): LitRouteCity[] {
  const litMap = aggregate(shops, provOf);
  const wishMap = aggregate(wishlist, provOf);

  const litCities: LitRouteCity[] = Array.from(litMap.entries())
    .sort(byRecency)
    .map(([city, info]) => ({
      city,
      prov: info.prov,
      litCount: info.count,
      wishCount: wishMap.get(city)?.count ?? 0,
      status: "lit" as const,
    }));

  const wishOnlyCities: LitRouteCity[] = Array.from(wishMap.entries())
    .filter(([city]) => !litMap.has(city))
    .sort(byRecency)
    .map(([city, info]) => ({
      city,
      prov: info.prov,
      litCount: 0,
      wishCount: info.count,
      status: "wish" as const,
    }));

  return [...litCities, ...wishOnlyCities].slice(0, 5);
}

/**
 * 想吃清单里还没吃过的城市，按最近加入的排序，供「下一站，也许是 XX」轮换展示。
 * 一旦某个想吃城市也出现在 shops 里（已经吃过了），就会被排除，
 * 实现「想吃全转吃过后下一站回退」的需求。
 */
export function pickNextWishCity(shops: RouteRecord[], wishlist: RouteRecord[]): string[] {
  const litCities = new Set(shops.map((s) => s.city));
  const byCity = new Map<string, number>();
  for (const w of wishlist) {
    if (litCities.has(w.city)) continue;
    const ts = w.createdAt ?? 0;
    const cur = byCity.get(w.city);
    if (cur === undefined || ts > cur) byCity.set(w.city, ts);
  }
  return Array.from(byCity.entries())
    .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0].localeCompare(b[0])))
    .map(([city]) => city);
}

// 1~5 个节点在暖绿足迹虚线上的预设坐标（viewBox 0 0 340 190），
// 沿对角线由近及远排布，文字标签与圆点互不遮挡、不出界。
const NODE_SLOTS: { cx: number; cy: number; tx: number; ty: number }[] = [
  { cx: 40, cy: 154, tx: 40, ty: 174 },
  { cx: 102, cy: 118, tx: 102, ty: 138 },
  { cx: 168, cy: 90, tx: 168, ty: 110 },
  { cx: 236, cy: 64, tx: 236, ty: 84 },
  { cx: 302, cy: 38, tx: 302, ty: 58 },
];

function buildFootpath(count: number): string {
  if (count <= 1) return "";
  const pts = NODE_SLOTS.slice(0, count);
  return pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.cx} ${p.cy}`).join(" ");
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function LitRouteCard({
  shops,
  wishlist,
  litCityTotal,
  provOf,
  goMap,
}: {
  shops: { id: number; city: string; prov: string; createdAt?: number }[];
  wishlist: { id: number; city: string; prov: string; createdAt?: number }[];
  litCityTotal: number;
  provOf: (city: string, fallbackProv?: string) => string;
  goMap: (prov: string, city?: string) => void;
}) {
  const nodes = useMemo(() => buildLitRouteNodes(shops, wishlist, provOf), [shops, wishlist, provOf]);
  const nextCities = useMemo(() => pickNextWishCity(shops, wishlist), [shops, wishlist]);
  const [activeCity, setActiveCity] = useState<string | null>(null);
  const [nextIdx, setNextIdx] = useState(0);

  useEffect(() => {
    setNextIdx(0);
  }, [nextCities.length]);

  useEffect(() => {
    if (nextCities.length <= 1) return;
    if (prefersReducedMotion()) return;
    const timer = window.setInterval(() => {
      setNextIdx((i) => (i + 1) % nextCities.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [nextCities.length]);

  const activeNode = useMemo(
    () => nodes.find((n) => n.city === activeCity) ?? null,
    [nodes, activeCity]
  );

  const isEmpty = nodes.length === 0;
  const defaultTarget = nodes[0] ?? null;

  const nextLabel = (() => {
    if (nextCities.length > 0) return `下一站，也许是${nextCities[nextIdx % nextCities.length]}`;
    if (shops.length > 0) return "再去加一家想吃的店吧";
    return "去点亮第一座城吧";
  })();

  const handleCardClick = () => {
    goMap(defaultTarget ? defaultTarget.prov : "guangdong");
  };

  const handleNextClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (nextCities.length > 1) {
      setNextIdx((i) => (i + 1) % nextCities.length);
    }
  };

  const handleNoteLinkClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!activeNode) return;
    goMap(activeNode.prov, activeNode.city);
  };

  return (
    <div
      className="map-card map-card-link lit-route-card"
      title="点开看大地图"
      onClick={handleCardClick}
    >
      <svg viewBox="0 0 340 190" role="img" aria-label="点亮路线示意">
        <path
          d="M18 148 C40 108, 30 84, 62 62 C96 40, 128 52, 160 38 C196 22, 232 34, 262 22 C292 10, 318 22, 330 16 L330 4 L10 4 C6 54, 26 96, 18 148 Z"
          fill="#F1E8CF"
        />
        <path d="M14 152 C70 138, 120 158, 178 146 C236 134, 288 150, 332 138 L332 190 L14 190 Z" fill="#DFE7D2" />
        {!isEmpty && (
          <path
            d={buildFootpath(nodes.length)}
            fill="none"
            stroke="#77966A"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray="1 7"
            opacity="0.75"
          />
        )}
        <g fontFamily="Xiaochengxu Round, PingFang SC, sans-serif" fontSize="11.5" fill="#6F6558">
          {nodes.map((n, i) => {
            const slot = NODE_SLOTS[i];
            if (!slot) return null;
            const lit = n.status === "lit";
            return (
              <g
                key={n.city}
                className="map-pin"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveCity(n.city);
                }}
              >
                {lit ? (
                  <circle cx={slot.cx} cy={slot.cy} r={9.5} fill="#FF8B35" opacity="0.22" />
                ) : null}
                {n.city === activeCity ? (
                  <circle cx={slot.cx} cy={slot.cy} r={8} fill="none" stroke="#2D2D2D" strokeWidth={1.2} opacity="0.55" />
                ) : null}
                <circle
                  cx={slot.cx}
                  cy={slot.cy}
                  r={5}
                  fill={lit ? "#FF8B35" : "none"}
                  stroke={lit ? "#2D2D2D" : "#F7C95C"}
                  strokeWidth={lit ? 1.4 : 1.6}
                  strokeDasharray={lit ? undefined : "2 2"}
                />
                <text x={slot.tx} y={slot.ty} textAnchor="middle" fill={lit ? "#6F6558" : "#B9AC93"}>
                  {n.city}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      <div className="map-note" role="status">
        {isEmpty ? (
          "还没有点亮的城市，点我去看地图或记第一顿吧～"
        ) : activeNode ? (
          activeNode.status === "lit" ? (
            <>
              <b>{activeNode.city}</b> · 记了 {activeNode.litCount} 家店{" "}
              <button type="button" className="map-note-link" onClick={handleNoteLinkClick}>
                去地图看看 ›
              </button>
            </>
          ) : (
            <>
              <b>{activeNode.city}</b> · 想吃清单里有 {activeNode.wishCount} 家，还没打卡{" "}
              <button type="button" className="map-note-link" onClick={handleNoteLinkClick}>
                去看看 ›
              </button>
            </>
          )
        ) : (
          "点一点点亮的城市，看看在那儿吃过啥～"
        )}
      </div>
      <div className="map-legend">
        <span>
          已点亮 <b>{litCityTotal}</b> 座城
        </span>
        <button type="button" className="map-legend-next" onClick={handleNextClick}>
          {nextLabel}
        </button>
      </div>
    </div>
  );
}
