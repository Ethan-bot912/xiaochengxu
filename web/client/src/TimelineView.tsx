import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { durText, isoOf, p2, parseIso, todayIso, type Card, type Dance, type Mood, type Sheet, type Shop, type State } from "./appTypes";
import { EditAct, SecHead, SeedTag, Stars } from "./AppWidgets";
import { CatSticker } from "./CatSticker";
import { CARD_POOL, CAT_MAP, DOODLES, DOW_NAMES, MOOD_FACES, danceStyleImg } from "./data";
import type { TimelinePreviewEntry } from "./DetailViews";
import { SwipeRow } from "./SwipeRow";

import girlCatOrange from "./assets/girl-cat-orange.webp";
import catWalk from "./assets/cat-walk.webp";
import tlHero from "./assets/tl-hero.webp";
import tlEmpty from "./assets/tl-empty.webp";
import tlEnv from "./assets/tl-env.webp";
import orangeWhole from "./assets/orange-whole.webp";

// ---------- 时间线 ----------
type TlEntry =
  | { kind: "eat"; iso: string; shop: Shop }
  | { kind: "dance"; iso: string; dance: Dance }
  | { kind: "card"; iso: string; card: Card }
  | { kind: "mood"; iso: string; mood: Mood };

const TL_PREVIEW = 7;

export function TimelineView({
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
