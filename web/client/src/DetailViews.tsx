import { useEffect, useRef, useState } from "react";
import { useLayerFocus } from "./useLayerFocus";
import catPeek from "./assets/cat-peek.webp";
import girlCatOrange from "./assets/girl-cat-orange.webp";
import orangeWhole from "./assets/orange-whole.webp";

// ---------- PhotoLightbox ----------

export function PhotoLightbox({
  urls,
  initialIndex,
  title,
  close,
  covered,
}: {
  urls: string[];
  initialIndex: number;
  title?: string;
  close: () => void;
  covered: boolean;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const focus = useLayerFocus(covered, () => closeButton.current);
  const total = urls.length;
  const clamp = (i: number) => Math.min(Math.max(i, 0), Math.max(total - 1, 0));
  const [index, setIndex] = useState(() => clamp(initialIndex));

  useEffect(() => {
    setIndex((i) => clamp(i));
  }, [total]);

  const goPrev = () => setIndex((i) => (total > 0 ? (i - 1 + total) % total : 0));
  const goNext = () => setIndex((i) => (total > 0 ? (i + 1) % total : 0));

  return (
    <div
      {...focus}
      className="scrim photo-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={title ?? "查看照片"}
      inert={covered}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        } else if (event.key === "ArrowLeft" && total > 1) {
          goPrev();
        } else if (event.key === "ArrowRight" && total > 1) {
          goNext();
        }
      }}
    >
      <button
        type="button"
        className="sheet-close lightbox-close"
        ref={closeButton}
        aria-label="关闭"
        style={{ minWidth: 44, minHeight: 44 }}
        onClick={close}
      >
        ×
      </button>
      {title ? <h2 className="hand lightbox-title">{title}</h2> : null}
      <div className="lightbox-body">
        {total > 1 ? (
          <button
            type="button"
            className="lightbox-nav lightbox-prev"
            aria-label="上一张"
            style={{ minWidth: 44, minHeight: 44 }}
            onClick={goPrev}
          >
            ‹
          </button>
        ) : null}
        {total > 0 ? (
          <img
            className="lightbox-img"
            src={urls[index]}
            alt={title ? `${title} ${index + 1}` : `照片 ${index + 1}`}
          />
        ) : null}
        {total > 1 ? (
          <button
            type="button"
            className="lightbox-nav lightbox-next"
            aria-label="下一张"
            style={{ minWidth: 44, minHeight: 44 }}
            onClick={goNext}
          >
            ›
          </button>
        ) : null}
      </div>
      {total > 0 ? (
        <p className="lightbox-count" aria-live="polite">
          {index + 1} / {total}
        </p>
      ) : null}
    </div>
  );
}

// ---------- DanceDetailSheet ----------

export type DetailDance = {
  id: number;
  date: string;
  minutes: number;
  studio: string;
  city?: string;
  address?: string;
  style?: string;
  timeText?: string;
  note?: string;
  isSeed?: boolean;
  photoUrls?: string[];
};

export type DetailMapPlace = { query: string; city?: string; address?: string };

export function DanceDetailSheet({
  dance,
  close,
  covered,
  onOpenPhoto,
  onEdit,
  onDelete,
  onOpenMap,
}: {
  dance: DetailDance;
  close: () => void;
  covered: boolean;
  onOpenPhoto: (urls: string[], index: number) => void;
  onEdit: () => void;
  onDelete: () => void;
  onOpenMap: (place: DetailMapPlace) => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const focus = useLayerFocus(covered, () => closeButton.current);
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 2600);
    return () => window.clearTimeout(t);
  }, [armed]);

  const photos = dance.photoUrls ?? [];
  const fullAddress = [dance.address, dance.city].filter(Boolean).join(" · ");

  return (
    <div
      {...focus}
      className="sheet dance-detail-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="跳舞详情"
      inert={covered}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="sheet-grabber" aria-hidden="true" />
      <div className="sheet-form-body dance-detail-body">
        <button
          type="button"
          className="sheet-close"
          ref={closeButton}
          aria-label="关闭"
          style={{ minWidth: 44, minHeight: 44 }}
          onClick={close}
        >
          ×
        </button>
        <h2 className="hand">
          {dance.date}
          {dance.isSeed ? <SeedTagLocal /> : null}
        </h2>
        <dl className="dance-detail-facts">
          {dance.timeText ? (
            <div className="dance-detail-row">
              <dt>时间</dt>
              <dd>{dance.timeText}</dd>
            </div>
          ) : null}
          {dance.style ? (
            <div className="dance-detail-row">
              <dt>舞种</dt>
              <dd>{dance.style}</dd>
            </div>
          ) : null}
          <div className="dance-detail-row">
            <dt>时长</dt>
            <dd>{dance.minutes} 分钟</dd>
          </div>
          <div className="dance-detail-row">
            <dt>舞房</dt>
            <dd>{dance.studio}</dd>
          </div>
          {fullAddress ? (
            <div className="dance-detail-row">
              <dt>地址</dt>
              <dd>
                <span>{fullAddress}</span>
                <button
                  type="button"
                  className="row-icon-btn place-pin"
                  aria-label="打开地图"
                  aria-haspopup="dialog"
                  onClick={() =>
                    onOpenMap({
                      query: dance.studio.trim(),
                      city: dance.city?.trim(),
                      address: dance.address?.trim(),
                    })
                  }
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 10c0 5-7 10-7 10S5 15 5 10a7 7 0 1 1 14 0Z" />
                    <circle cx="12" cy="10" r="2.4" />
                  </svg>
                </button>
              </dd>
            </div>
          ) : null}
          {dance.note ? (
            <div className="dance-detail-row">
              <dt>备注</dt>
              <dd>{dance.note}</dd>
            </div>
          ) : null}
        </dl>
        {photos.length > 0 ? (
          <div className="dance-detail-photos" role="group" aria-label="练舞照片">
            {photos.map((url, i) => (
              <button
                type="button"
                key={`${url}-${i}`}
                className="dance-detail-photo-thumb"
                aria-label={`查看第 ${i + 1} 张照片`}
                style={{ minWidth: 44, minHeight: 44 }}
                onClick={() => onOpenPhoto(photos, i)}
              >
                <img src={url} alt="" />
              </button>
            ))}
          </div>
        ) : null}
        <div className="dance-detail-actions">
          <button
            type="button"
            className="dance-detail-edit-btn"
            aria-label="编辑"
            style={{ minWidth: 44, minHeight: 44 }}
            onClick={onEdit}
          >
            编辑
          </button>
          <button
            type="button"
            aria-label={armed ? "确认删除" : "删除"}
            className={`dance-detail-delete-btn${armed ? " armed" : ""}`}
            style={{ minWidth: 44, minHeight: 44 }}
            onClick={() => {
              if (armed) onDelete();
              else setArmed(true);
            }}
          >
            {armed ? "确认删?" : "删除"}
          </button>
        </div>
      </div>
    </div>
  );
}

function SeedTagLocal() {
  return <span className="seed-tag">示例</span>;
}

// ---------- TimelineCardModal ----------

export type TimelinePreviewEntry =
  | { kind: "eat"; iso: string; title: string; catName: string; catImg: string; stars: number; city: string; address?: string; note?: string; dishes?: string[]; photoUrls?: string[]; }
  | { kind: "dance"; iso: string; studio: string; minutes: number; style?: string; timeText?: string; city?: string; address?: string; note?: string; photoUrls?: string[]; }
  | { kind: "card"; iso: string; name: string; faceImg?: string; moodWord: string; tags: string[]; }
  | { kind: "mood"; iso: string; word: string; faceImg?: string; note?: string; };

const TIMELINE_PREVIEW_LABELS = { eat: "吃一顿", dance: "跳舞", card: "每日一卡", mood: "心情" };

export function TimelineCardModal({
  entry,
  close,
  covered,
  onOpenPhoto,
}: {
  entry: TimelinePreviewEntry;
  close: () => void;
  covered: boolean;
  onOpenPhoto: (urls: string[], index: number, title?: string) => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const focus = useLayerFocus(covered, () => closeButton.current);
  const label = TIMELINE_PREVIEW_LABELS[entry.kind];
  const dateText = new Date(entry.iso).toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
    timeZone: "UTC",
  });

  let title: string;
  let art: string | undefined;
  let facts: [string, string | undefined][];
  let chips: string[] | undefined;
  let photos: string[] | undefined;

  switch (entry.kind) {
    case "eat":
      title = entry.title;
      art = entry.catImg;
      facts = [["分类", entry.catName], ["城市", entry.city], ["地址", entry.address], ["备注", entry.note]];
      chips = entry.dishes;
      photos = entry.photoUrls;
      break;
    case "dance":
      title = entry.studio || "练舞记录";
      art = orangeWhole;
      facts = [
        ["时长", `${entry.minutes} 分钟`], ["舞种", entry.style], ["时间段", entry.timeText],
        ["城市", entry.city], ["地址", entry.address], ["备注", entry.note],
      ];
      photos = entry.photoUrls;
      break;
    case "card":
      title = entry.name;
      art = entry.faceImg;
      facts = [["心情", entry.moodWord]];
      chips = entry.tags;
      break;
    case "mood":
      title = entry.word;
      art = entry.faceImg;
      facts = [["备注", entry.note]];
      break;
  }

  const visibleFacts = facts.filter(([, value]) => value);

  return (
    <div
      {...focus}
      className="sheet tl-preview-modal"
      role="dialog"
      aria-modal="true"
      aria-label={`${label} · ${title}`}
      inert={covered}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="tl-preview-card">
        <div className="tl-preview-head">
          <time className="tl-preview-date" dateTime={entry.iso}>{dateText}</time>
          <span className={`tl-preview-badge ${entry.kind}`}>{label}</span>
          <button
            type="button"
            className="sheet-close tl-preview-close"
            ref={closeButton}
            aria-label="关闭"
            onClick={close}
          >
            ×
          </button>
        </div>
        <div className="tl-preview-body">
          {art ? <img className="tl-preview-art" src={art} alt="" /> : null}
          <h2 className="hand tl-preview-title">{title}</h2>
          {entry.kind === "eat" ? (
            <p className="tl-preview-stars">
              {entry.stars > 0 ? (
                <>
                  <span className="sr-only">{entry.stars} 星</span>
                  <span aria-hidden="true">{"★".repeat(entry.stars)}</span>
                </>
              ) : "未评分"}
            </p>
          ) : null}
          {visibleFacts.length > 0 ? (
            <dl className="tl-preview-facts">
              {visibleFacts.map(([name, value]) => (
                <div className="tl-preview-row" key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {chips && chips.length > 0 ? (
            <div className="dish-chips" role="group" aria-label={entry.kind === "eat" ? "推荐菜" : "标签"}>
              {chips.map((chip, i) => (
                <span className="dish-chip" key={`${i}-${chip}`}>{chip}</span>
              ))}
            </div>
          ) : null}
          {photos && photos.length > 0 ? (
            <div className="photo-grid" role="group" aria-label="照片">
              {photos.map((url, i, urls) => (
                <button
                  key={`${i}-${url}`}
                  type="button"
                  className="photo-grid-thumb"
                  aria-label={`查看第 ${i + 1} 张照片`}
                  aria-haspopup="dialog"
                  onClick={() => onOpenPhoto(urls, i, title)}
                >
                  <img src={url} alt="" />
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <button type="button" className="sheet-done tl-preview-done" onClick={close}>
          合上小卡片
        </button>
      </div>
    </div>
  );
}

// ---------- SearchSheet ----------

export type SearchShop = {
  id: number;
  name: string;
  city?: string;
  address?: string;
  dishes?: string[];
  photoUrls?: string[];
};

export type SearchWish = {
  id: number;
  name: string;
  city?: string;
  address?: string;
  note?: string;
};

export type SearchDance = {
  id: number;
  studio: string;
  date: string;
  city?: string;
  address?: string;
  style?: string;
  note?: string;
  photoUrls?: string[];
};

export type SearchCard = {
  id: number;
  name: string;
  tags?: string[];
  note?: string;
};

export type SearchMood = {
  id: number;
  word: string;
  note?: string;
};

type SearchKind = "all" | "shop" | "wish" | "dance" | "moodcard";

type SearchHit =
  | { kind: "shop"; item: SearchShop }
  | { kind: "wish"; item: SearchWish }
  | { kind: "dance"; item: SearchDance }
  | { kind: "card"; item: SearchCard }
  | { kind: "mood"; item: SearchMood };

const SEARCH_FILTERS: { key: SearchKind; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "shop", label: "吃过" },
  { key: "wish", label: "想吃" },
  { key: "dance", label: "跳舞" },
  { key: "moodcard", label: "心情·卡片" },
];

function norm(s?: string) {
  return (s ?? "").toLowerCase();
}

function haystack(parts: (string | undefined)[]) {
  return parts.filter(Boolean).map((p) => norm(p)).join(" ");
}

function matchShop(shop: SearchShop, q: string) {
  if (!q) return true;
  return haystack([shop.name, shop.city, shop.address, ...(shop.dishes ?? [])]).includes(q);
}
function matchWish(wish: SearchWish, q: string) {
  if (!q) return true;
  return haystack([wish.name, wish.city, wish.address, wish.note]).includes(q);
}
function matchDance(dance: SearchDance, q: string) {
  if (!q) return true;
  return haystack([dance.studio, dance.city, dance.address, dance.style, dance.note]).includes(q);
}
function matchCard(card: SearchCard, q: string) {
  if (!q) return true;
  return haystack([card.name, card.note, ...(card.tags ?? [])]).includes(q);
}
function matchMood(mood: SearchMood, q: string) {
  if (!q) return true;
  return haystack([mood.word, mood.note]).includes(q);
}

function summarizeHit(hit: SearchHit): { title: string; sub: string; typeLabel: string } {
  if (hit.kind === "shop") {
    return {
      title: hit.item.name,
      sub: [hit.item.city, hit.item.address, ...(hit.item.dishes ?? [])].filter(Boolean).join(" · "),
      typeLabel: "吃过",
    };
  }
  if (hit.kind === "wish") {
    return {
      title: hit.item.name,
      sub: [hit.item.city, hit.item.address, hit.item.note].filter(Boolean).join(" · "),
      typeLabel: "想吃",
    };
  }
  if (hit.kind === "dance") {
    return {
      title: hit.item.studio,
      sub: [hit.item.style, hit.item.city, hit.item.address, hit.item.note].filter(Boolean).join(" · "),
      typeLabel: "跳舞",
    };
  }
  if (hit.kind === "card") {
    return {
      title: hit.item.name,
      sub: [...(hit.item.tags ?? []), hit.item.note].filter(Boolean).join(" · "),
      typeLabel: "卡片",
    };
  }
  return {
    title: hit.item.word,
    sub: hit.item.note ?? "",
    typeLabel: "心情",
  };
}

export function SearchSheet({
  shops,
  wishlist,
  dances,
  cards,
  moods,
  close,
  covered,
  onPickShop,
  onPickWish,
  onPickDance,
  onPickCard,
  onPickMood,
}: {
  shops: SearchShop[];
  wishlist: SearchWish[];
  dances: SearchDance[];
  cards: SearchCard[];
  moods: SearchMood[];
  close: () => void;
  covered: boolean;
  onPickShop: (id: number) => void;
  onPickWish: (id: number) => void;
  onPickDance: (id: number) => void;
  onPickCard: (id: number) => void;
  onPickMood: (id: number) => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const focus = useLayerFocus(covered, () => closeButton.current);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<SearchKind>("all");

  const q = norm(query.trim());

  const hits: SearchHit[] = [];
  if (kind === "all" || kind === "shop") {
    for (const item of shops) if (matchShop(item, q)) hits.push({ kind: "shop", item });
  }
  if (kind === "all" || kind === "wish") {
    for (const item of wishlist) if (matchWish(item, q)) hits.push({ kind: "wish", item });
  }
  if (kind === "all" || kind === "dance") {
    for (const item of dances) if (matchDance(item, q)) hits.push({ kind: "dance", item });
  }
  if (kind === "all" || kind === "moodcard") {
    for (const item of cards) if (matchCard(item, q)) hits.push({ kind: "card", item });
    for (const item of moods) if (matchMood(item, q)) hits.push({ kind: "mood", item });
  }

  const pick = (hit: SearchHit) => {
    if (hit.kind === "shop") onPickShop(hit.item.id);
    else if (hit.kind === "wish") onPickWish(hit.item.id);
    else if (hit.kind === "dance") onPickDance(hit.item.id);
    else if (hit.kind === "card") onPickCard(hit.item.id);
    else onPickMood(hit.item.id);
  };

  return (
    <div
      {...focus}
      className="sheet search-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="搜索"
      inert={covered}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="sheet-grabber" aria-hidden="true" />
      <div className="sheet-form-body search-sheet-body">
        <img className="search-sheet-art" src={girlCatOrange} alt="" aria-hidden="true" />
        <div className="search-sheet-head" style={{ display: "flex", alignItems: "center" }}>
          <h2 className="hand">搜索</h2>
          <img className="search-sheet-cat" src={catPeek} alt="" width={36} />
          <button
            type="button"
            className="sheet-close search-close-inline"
            ref={closeButton}
            aria-label="关闭"
            style={{ position: "static", marginInlineStart: "auto", minWidth: 44, minHeight: 44 }}
            onClick={close}
          >
            ×
          </button>
        </div>
        <div className="search-input-row">
          <input
            ref={inputRef}
            type="search"
            className="search-input"
            placeholder="搜店名、菜、地址、舞种、标签、心情…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="搜索关键字"
          />
          {query ? (
            <button
              type="button"
              className="search-clear-btn"
              aria-label="清空"
              style={{ minWidth: 44, minHeight: 44 }}
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
            >
              ×
            </button>
          ) : null}
        </div>
        <div className="search-filter-pills" role="group" aria-label="按类型筛选">
          {SEARCH_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`search-filter-pill${kind === f.key ? " active" : ""}`}
              aria-pressed={kind === f.key}
              onClick={() => setKind(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <ul className="search-results-list">
          {hits.length === 0 ? (
            <li className="search-empty-hint">没找到，换个关键字试试。</li>
          ) : (
            hits.map((hit) => {
              const { title, sub, typeLabel } = summarizeHit(hit);
              return (
                <li key={`${hit.kind}-${hit.item.id}`}>
                  <button type="button" className="search-result-row" onClick={() => pick(hit)}>
                    <span className="search-result-type">{typeLabel}</span>
                    <span className="search-result-title">{title}</span>
                    {sub ? <span className="search-result-sub">{sub}</span> : null}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
}
