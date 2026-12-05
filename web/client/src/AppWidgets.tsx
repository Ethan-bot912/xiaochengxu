import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import {
  cardDateText, durText, isoOf, levelOf, parseIso, LEVEL_TEXT, SCALE_BG, SCALE_TEXT,
  type Card, type Dance, type Tab,
} from "./appTypes";
import { CARD_POOL, DOODLES, DOW_NAMES, MOOD_FACES } from "./data";
import { HapticContext } from "./haptic";
import type { MapPlace } from "./PlaceLookupSheet";
import { useLayerFocus } from "./useLayerFocus";

import sunImg from "./assets/sun.png";
import cardBack from "./assets/card-back.webp";
import orangeWhole from "./assets/orange-whole.webp";
import orangeFlag from "./assets/orange-flag.webp";
import bgPicnic from "./assets/bg-picnic.webp";
import bgReading from "./assets/bg-reading.webp";
import bgSea from "./assets/bg-sea.webp";
import bgBwcat from "./assets/bg-bwcat.webp";
import bgSlice from "./assets/bg-slice.webp";

export const MapPlaceContext = createContext<((place: MapPlace) => void) | null>(null);

// ---------- 小组件 ----------
export function MapPin({ query, city, address }: MapPlace) {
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

export function SeedTag() {
  return <span className="seed-tag">示例</span>;
}

export function Stars({ n }: { n: number }) {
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

export function SecHead({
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
export function HeatGrid({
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

export function HeatScale() {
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
export function EditAct({ label, onEdit }: { label: string; onEdit: () => void }) {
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

export function DanceRecLine({ d, seedTag, onDelete, onEdit, onOpenDetail }: { d: Dance; seedTag?: boolean; onDelete?: () => void; onEdit?: () => void; onOpenDetail?: (d: Dance) => void }) {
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

export function MoodBackFace({ moodWord, date }: { moodWord: string; date: string }) {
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

export function MilestoneCelebration({ message, close }: { message: string; close: () => void }) {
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

export function BgArt({ tab }: { tab: Tab }) {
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

// ---------- 卡片放大查看 ----------
export function CardViewer({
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
