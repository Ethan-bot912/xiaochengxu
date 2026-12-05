import { useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { buildWeeks, cardDateText, cityOf, todayIso, type Card, type Sheet, type State, type TodayDraw } from "./appTypes";
import { EditAct, HeatGrid, HeatScale, MapPin, MoodBackFace, SecHead, SeedTag } from "./AppWidgets";
import { canAutoCloseCard, needsRedrawConfirmation } from "./card-draft";
import { CatSticker } from "./CatSticker";
import { CARD_POOL, CARD_TAGS, CITY_PROV, MOOD_EMOTICONS, MOOD_FACES } from "./data";
import { HapticContext } from "./haptic";
import { HomeHeader } from "./HomeHeader";
import { LitRouteCard } from "./LitRouteCard";
import { normalizeCity as normCity } from "./places";
import type { SafetyStatus } from "./rpc";
import { SwipeRow } from "./SwipeRow";

import girlHeadOrange from "./assets/girl-head-orange.webp";
import girlCatOrange from "./assets/girl-cat-orange.webp";
import boxImg from "./assets/box.webp";
import catPartner from "./assets/cat-partner.webp";
import catNap from "./assets/cat-nap.webp";
import catOrange from "./assets/cat-orange.webp";
import musicNote from "./assets/music-note.webp";
import quickFood from "./assets/quick-food.webp";
import quickMood from "./assets/quick-mood.webp";

// ---------- 首页 ----------
export function HomeView({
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


  return (
    <div className="home-view">
      {/* 顶部 */}
      <HomeHeader
        now={now}
        haptics={haptics}
        toggleHaptics={toggleHaptics}
        safetyStatus={safetyStatus}
        openSafety={openSafety}
        openSearch={openSearch}
        bannerDismissed={bannerDismissed}
        setBannerDismissed={setBannerDismissed}
      />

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
