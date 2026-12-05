import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { cityOf, fmtMD, type Sheet, type Shop, type State, type Wish } from "./appTypes";
import { EditAct, MapPin, SeedTag, Stars } from "./AppWidgets";
import { CatSticker } from "./CatSticker";
import { CAT_MAP, CITY_PROV, GD_CITY_ORDER, PROV_CITY_POS, type ProvInfo } from "./data";
import { normalizeCity as normCity } from "./places";
import { SwipeRow } from "./SwipeRow";
import { ZoomableMap } from "./ZoomableMap";

import catPeek from "./assets/cat-peek.webp";
import girlMap from "./assets/girl-map.webp";
import mapChina from "./assets/map-china.webp";
import pinLit from "./assets/pin-lit.webp";
import orangeWhole from "./assets/orange-whole.webp";
import wishPin from "./assets/wish-pin.webp";

// ---------- 地图视图 ----------
export function MapView({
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
