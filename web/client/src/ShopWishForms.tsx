import { useContext, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { cityOf, todayIso, type Shop, type State, type Wish } from "./appTypes";
import { MapPlaceContext } from "./AppWidgets";
import { CATS, CITY_PROV, PROVINCES, filterFoodCats } from "./data";
import { MAX_FORM_PHOTOS, PhotoMultiPicker, StarRow, type DraftPhoto } from "./FormControls";
import { HapticContext } from "./haptic";
import { LocationFields, useFormPlace } from "./LocationFields";
import { normalizeCity as normCity } from "./places";

const DEFAULT_FOOD_CATS = CATS.slice(0, 12);
const MAX_FORM_DISHES = 12;

export function ShopForm({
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

export function WishForm({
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
