import { useCallback, useLayoutEffect, useRef, useState, type FocusEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import {
  HAPTIC_PREF, cityOf, loadHapticPreference, scrollToPageTop,
  type Card, type Dance, type MapRequest, type Sheet, type Tab,
} from "./appTypes";
import { BgArt, CardViewer, MapPlaceContext, MilestoneCelebration } from "./AppWidgets";
import { DanceForm, MoodForm } from "./DanceMoodForms";
import { DanceView } from "./DanceView";
import { PROV_MAP, type ProvInfo } from "./data";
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
import { HapticContext } from "./haptic";
import { HomeView } from "./HomeView";
import { FormSheet } from "./LocationFields";
import { MapView } from "./MapView";
import { PlaceLookupSheet, type MapPlace } from "./PlaceLookupSheet";
import { playNativeHaptic, type HapticStyle, getSafetyStatus } from "./rpc";
import { SafetySheet, SignExpiryModal } from "./SafetySheet";
import { ShopForm, WishForm } from "./ShopWishForms";
import { TimelineView } from "./TimelineView";

import orangeWhole from "./assets/orange-whole.webp";
import navHome from "./assets/nav-home.png";
import navMap from "./assets/nav-map.png";
import navTimeline from "./assets/nav-timeline.png";
import navDance from "./assets/nav-dance.png";

export { isoOf } from "./appTypes";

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
