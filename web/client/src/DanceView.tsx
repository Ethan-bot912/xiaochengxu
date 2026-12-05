import { useContext, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { LEVEL_TEXT, buildWeeks, isoOf, levelOf, parseIso, todayIso, type Dance, type Sheet, type State } from "./appTypes";
import { DanceRecLine, HeatGrid, HeatScale, SecHead } from "./AppWidgets";
import { CatSticker } from "./CatSticker";
import { DOW_NAMES } from "./data";
import { HapticContext } from "./haptic";

import girlDanceOrange from "./assets/girl-dance-orange.webp";
import catStretch from "./assets/cat-stretch.webp";

// ---------- 舞蹈历 ----------
export function DanceView({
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
