import { createContext, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLayerFocus } from "./useLayerFocus";
import { CITY_PROV, MUNICIPALITY_NAMES, PROVINCES, PROV_CITY_POS } from "./data";
import type { MapPlace } from "./PlaceLookupSheet";
import { normalizeCity, parsePlaceShare, type PlaceResult } from "./places";
import { completePlaces, getLocationContext, readPlaceClipboard, resolvePlace, type LocationContext, type PlaceSuggestion } from "./rpc";

type FormPlace = { name: string; city: string; address: string; province?: string };
const noRecentCities: string[] = [];
const emptyPlace: FormPlace = { name: "", city: "", address: "" };
const placeCityNames = Object.keys(CITY_PROV).sort((a, b) => b.length - a.length);
const cityGroups = PROVINCES.map(({ key, short, full }) => {
  const names = Object.keys(PROV_CITY_POS[key]!);
  const municipality = MUNICIPALITY_NAMES[key];
  const cities = municipality ? [municipality] : [...new Set([
    ...names, ...placeCityNames.filter((city) => CITY_PROV[city] === key),
  ])];
  return { key, short, full, cities, districtAliases: municipality ? names : [] };
});

export function filterCityChoices(keyword: string) {
  const terms = keyword.trim().split(/\s+/).filter(Boolean);
  return cityGroups.map((group) => ({
    ...group,
    cities: group.cities.filter((city) => terms.every((term) =>
      `${group.full}${city}`.includes(term) || group.districtAliases.some((name) => name.includes(term)),
    )),
  })).filter(({ cities }) => cities.length > 0);
}

export function useFormPlace(initial: FormPlace = emptyPlace) {
  const [place, setPlace] = useState(initial);
  const [defaultPlace, setDefaultPlace] = useState<Pick<FormPlace, "city" | "province">>();
  const dirty = place.name.trim() !== initial.name.trim() ||
    place.city.trim() !== (defaultPlace?.city ?? initial.city.trim()) ||
    place.address.trim() !== initial.address.trim() ||
    place.province !== (defaultPlace ? defaultPlace.province : initial.province);
  const setDefaultCity = useCallback((city: string, province?: string) => {
    setDefaultPlace({ city, province });
    setPlace((current) => current.city.trim() ? current : { ...current, city, province });
  }, []);
  return { place, setPlace, dirty, setDefaultCity };
}

export function mergeLocatedCity(current: FormPlace, city: string, requestedRevision: number, currentRevision: number) {
  if (!city || requestedRevision !== currentRevision) return;
  return { ...current, city, province: CITY_PROV[city] };
}

export function addressCityStatus(original: string, { city, address }: Pick<FormPlace, "city" | "address">) {
  const normalized = normalizeCity(city);
  const originalCity = address.trim() ? original || normalized : "";
  return { originalCity, needsReview: Boolean(originalCity && normalized && normalized !== originalCity) };
}

const CityPickerSlot = createContext<{
  mount: HTMLDivElement | null;
  open: boolean;
  setOpen: (open: boolean) => void;
} | null>(null);

export function FormSheet({ close, children, covered }: { close: () => void; children: ReactNode; covered: boolean }) {
  const [mount, setMount] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const focus = useLayerFocus(covered, () =>
    open ? mount?.querySelector<HTMLButtonElement>(".city-picker-back") ?? null : closeButton.current,
  );
  useEffect(() => {
    if (covered) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== "Escape") return;
      if (open) setOpen(false);
      else close();
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [open, covered, close]);

  return (
    <div {...focus} className={`sheet form-sheet${open ? " choosing-city" : ""}`} role="dialog" aria-modal="true"
      aria-label={open ? "选择城市" : "记一笔"} inert={covered}>
      <div className="sheet-grabber" aria-hidden="true" />
      <div className="sheet-form-body" inert={open}>
        <button type="button" className="sheet-close" ref={closeButton} aria-label="关闭" onClick={close}>×</button>
        <CityPickerSlot.Provider value={{ mount, open, setOpen }}>{children}</CityPickerSlot.Provider>
      </div>
      <div className="sheet-city-layer" ref={setMount} inert={!open} />
    </div>
  );
}

function CityPicker({ initialProvince, choose, back }: {
  initialProvince?: string;
  choose: (city: string, province: string) => void;
  back: () => void;
}) {
  const [province, setProvince] = useState(initialProvince);
  const [keyword, setKeyword] = useState("");
  const backButton = useRef<HTMLButtonElement>(null);
  const groups = filterCityChoices(keyword);
  const active = groups.find(({ key }) => key === province) ?? groups[0];
  useLayoutEffect(() => { backButton.current?.focus({ preventScroll: true }); }, []);

  return (
    <section className="city-picker" aria-labelledby="city-picker-title">
      <div className="city-picker-head">
        <button type="button" className="city-picker-back" ref={backButton} onClick={back}><span aria-hidden="true">‹</span> 返回</button>
        <h3 id="city-picker-title" className="hand">选择城市</h3>
      </div>
      <input type="search" aria-label="筛选省或市" placeholder="搜省或市，如广东 深圳" value={keyword}
        onChange={(event) => setKeyword(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
      {active ? (
        <div className="city-picker-columns">
          <div aria-label="省份" role="group">
            {groups.map(({ key, short }) => (
              <button key={key} type="button" aria-pressed={active.key === key} onClick={() => setProvince(key)}>{short}</button>
            ))}
          </div>
          <div aria-label={`${active.short}的城市`} role="group" key={active.key}>
            {active.cities.map((city) => (
              <button key={city} type="button" onClick={() => choose(city, active.key)}>{city}</button>
            ))}
          </div>
        </div>
      ) : <p className="place-note">没找到这个城市，可以返回手填。</p>}
    </section>
  );
}

export function LocationFields({ prefix, kind, place, change, setDefaultCity, openMap, showToast, recentCities = noRecentCities, recentNames = noRecentCities }: {
  prefix: string;
  kind: "shop" | "dance";
  place: FormPlace;
  change: (value: FormPlace) => void;
  setDefaultCity: (city: string, province?: string) => void;
  openMap: (place: MapPlace) => void;
  showToast: (message: string) => void;
  recentCities?: string[];
  recentNames?: string[];
}) {
  const { name, city, address, province } = place;
  const label = kind === "dance" ? "舞房" : "店名";
  const picker = useContext(CityPickerSlot)!;
  const [pickerVisit, setPickerVisit] = useState(0);
  const [showAddress, setShowAddress] = useState(Boolean(address));
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [composing, setComposing] = useState(false);
  const [gps, setGps] = useState<LocationContext>();
  const [nearby, setNearby] = useState<PlaceResult[]>();
  const [locating, setLocating] = useState(false);
  const [reading, setReading] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [note, setNote] = useState("");
  const [addressCity, setAddressCity] = useState("");
  const [suggestions, setSuggestions] = useState<{ key: string; items: PlaceSuggestion[] }>();
  const input = useRef<HTMLInputElement>(null);
  const pickerButton = useRef<HTMLButtonElement>(null);
  const nameGroup = useRef<HTMLDivElement>(null);
  const needsDefaultCity = useRef(!city.trim());
  const edits = useRef(0);
  const cityEdits = useRef(0);
  const placeRef = useRef(place);
  const changeRef = useRef(change);
  useLayoutEffect(() => {
    placeRef.current = place;
    changeRef.current = change;
  }, [place, change]);
  useLayoutEffect(() => {
    if (!picker.open && pickerVisit > 0) pickerButton.current?.focus({ preventScroll: true });
  }, [picker.open, pickerVisit]);

  const query = name.trim();
  const normalized = normalizeCity(city);
  const { needsReview: addressNeedsReview } = addressCityStatus(addressCity, place);
  const nearbyAllowed = gps?.lat !== undefined && gps.lng !== undefined && (!normalized || !gps.city || gps.city === normalized);
  const lat = nearbyAllowed ? gps.lat : undefined;
  const lng = nearbyAllowed ? gps.lng : undefined;
  const searchKey = JSON.stringify([query, normalized, lat, lng]);
  const matches = suggestions?.key === searchKey ? suggestions.items : undefined;

  const acceptLocation = useEffectEvent((location: LocationContext) => {
    setGps(location);
    if (!placeRef.current.city.trim() && location.city && cityEdits.current === 0) {
      setDefaultCity(location.city, CITY_PROV[location.city]);
    }
  });
  useEffect(() => {
    let active = true;
    if (needsDefaultCity.current) {
      void getLocationContext(false).then((location) => {
        if (active) acceptLocation(location);
      }, () => {});
    }
    return () => { active = false; edits.current++; };
  }, []);

  useEffect(() => {
    if (!showSuggestions || composing || query.length < 2) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      const region = lat === undefined ? { city: normalized } : { city: normalized, lat, lng: lng! };
      const items = await completePlaces(query, region).catch(() => []);
      if (active) setSuggestions({ key: searchKey, items });
    }, 280);
    return () => { active = false; window.clearTimeout(timer); };
  }, [showSuggestions, composing, query, normalized, lat, lng, searchKey]);

  useEffect(() => {
    if (!showSuggestions) return;
    const dismissOutside = (event: PointerEvent) => {
      if (!nameGroup.current?.contains(event.target as Node)) setShowSuggestions(false);
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    return () => document.removeEventListener("pointerdown", dismissOutside, true);
  }, [showSuggestions]);

  useEffect(() => {
    if (!showSuggestions || query || lat === undefined || nearby !== undefined) return;
    let active = true;
    void getLocationContext(false, kind, placeCityNames)
      .then((location) => { if (active) setNearby(location.nearby); }, () => { if (active) setNearby([]); });
    return () => { active = false; };
  }, [showSuggestions, query, lat, kind, nearby]);

  const edit = (next: FormPlace, didEditCity = false) => {
    edits.current++;
    if (didEditCity) cityEdits.current++;
    placeRef.current = next;
    setNote("");
    changeRef.current(next);
  };
  const changeCity = (next: FormPlace) => {
    const current = placeRef.current;
    setAddressCity((original) => addressCityStatus(original, current).originalCity);
    edit(next, true);
  };
  const closePicker = () => picker.setOpen(false);
  const chooseCity = (nextCity: string, nextProvince?: string) => {
    changeCity({ ...placeRef.current, city: nextCity, province: nextProvince });
    closePicker();
  };
  const fill = (result: PlaceResult, fromPaste = false) => {
    edit({
      name: result.name,
      city: result.city || city,
      address: result.address,
      province: !result.city || normalizeCity(result.city) === normalized ? province : CITY_PROV[result.city],
    }, Boolean(result.city));
    setAddressCity("");
    setShowAddress(Boolean(result.address));
    setShowSuggestions(false);
    input.current?.blur();
    if (fromPaste) showToast(`已从分享文字填好${label}和地址`);
  };
  const locate = async () => {
    if (locating) return;
    const cityRevision = cityEdits.current;
    const revision = edits.current;
    setLocating(true);
    setNote("");
    const location = await getLocationContext(true).catch(() => null);
    setLocating(false);
    if (!input.current) return;
    if (location) {
      const openNearby = location.lat !== undefined && edits.current === revision && !query;
      setGps(location);
      setNearby(undefined);
      const current = placeRef.current;
      const next = mergeLocatedCity(current, location.city, cityRevision, cityEdits.current);
      if (next) {
        if (!current.city.trim() && cityRevision === 0) setDefaultCity(next.city, next.province);
        else changeCity(next);
      }
      if (openNearby) setShowSuggestions(true);
    }
    if (!location?.city) setNote("暂时取不到城市，可以手填或选城市。");
  };
  const paste = async () => {
    if (reading) return;
    const revision = ++edits.current;
    setReading(true);
    setNote("");
    const result = await readPlaceClipboard({ city: normalized, knownCities: placeCityNames }).catch(() => null);
    setReading(false);
    if (edits.current !== revision) return;
    const parsed = result?.place ?? (result && parsePlaceShare(result.text, placeCityNames, normalized));
    if (parsed) fill(parsed, true);
    else setNote("剪贴板没有可识别的地点。可以在上面的输入框里粘贴分享文字。");
  };
  const select = async (suggestion: PlaceSuggestion) => {
    if (resolving) return;
    const revision = ++edits.current;
    setResolving(true);
    setNote("");
    const region = lat === undefined ? {} : { lat, lng: lng! };
    const result = await resolvePlace(suggestion, { city: normalized, knownCities: placeCityNames, ...region }).catch(() => null);
    setResolving(false);
    if (edits.current !== revision) return;
    if (result) fill(result);
    else {
      edit({ ...placeRef.current, name: suggestion.title });
      setShowSuggestions(false);
      input.current?.blur();
      setNote(`已填${label}，详细地址可以手填，或去高德、点评查找。`);
    }
  };

  const showNearby = !query && nearbyAllowed;
  const showMatches = query.length >= 2 && !composing;
  const suggestionsOpen = showSuggestions && (showNearby || showMatches);
  const external = () => {
    setShowSuggestions(false);
    openMap({ query, city: normalized, address: address.trim() });
  };
  return (
    <div className="place-fields">
      <div className="place-name-group place-field" ref={nameGroup} onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setShowSuggestions(false);
      }} onKeyDown={(event) => {
        if (event.key === "Escape" && showSuggestions) {
          event.stopPropagation();
          setShowSuggestions(false);
          input.current?.focus();
        }
      }}>
        <div className="place-field-head">
          <label className="f-label" htmlFor={`${prefix}-name`}>{label}</label>
          <button type="button" className="place-control" onClick={() => void paste()} disabled={reading}>
            <span aria-hidden="true">📋</span> {reading ? "读取中…" : "粘贴高德/点评"}
          </button>
        </div>
        <input id={`${prefix}-name`} ref={input} className="place-name-input" type="text" autoComplete="off"
          placeholder={kind === "dance" ? "输入舞房名，也可以直接记" : "输入店名，也可以直接记"}
          maxLength={60} value={name}
          onFocus={() => setShowSuggestions(true)}
          onChange={(event) => { edit({ ...place, name: event.target.value }); setShowSuggestions(true); }}
          onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
          onPaste={(event) => {
            const parsed = parsePlaceShare(event.clipboardData.getData("text"), placeCityNames, normalized);
            if (!parsed) return;
            event.preventDefault();
            fill(parsed, true);
          }}
        />
        {suggestionsOpen ? (
          <div className="place-suggestions" aria-label={showMatches ? "地点联想" : "附近地点"}>
            {showNearby ? <p className="place-note">附近{kind === "dance" ? "舞房" : "店铺"}</p> : null}
            {(showMatches ? matches : nearby)?.length ? (
              <ul className="place-results">
                {showMatches ? matches?.map((item) => (
                  <li key={item.id}><button type="button" disabled={resolving}
                    onClick={() => void select(item)}><span><strong>{item.title}</strong><small>{item.subtitle}</small></span><span className="place-use">填入</span></button></li>
                )) : nearby?.map((item) => (
                  <li key={`${item.name}·${item.subtitle}`}><button type="button"
                    onClick={() => fill(item)}><span><strong>{item.name}</strong><small>{item.subtitle}</small></span><span className="place-use">填入</span></button></li>
                ))}
              </ul>
            ) : <p className="place-note" role="status">
              {showMatches ? matches ? "没搜到也可以直接记下。" : "正在找地点…" : nearby ? "附近暂时没有建议。" : "正在找附近地点…"}
            </p>}
            {query ? <button type="button" className="place-link" onClick={external}>去高德或点评找 ↗</button> : null}
          </div>
        ) : null}
        {recentNames.length ? (
          <div className="f-chips" aria-label="最近舞房">
            {recentNames.map((recent) => <button key={recent} type="button" className={`f-chip${name === recent ? " on" : ""}`}
              onClick={() => edit({ ...place, name: recent })}>{recent}</button>)}
          </div>
        ) : null}
      </div>
      <div className="place-field">
        <div className="place-field-head">
          <label className="f-label" htmlFor={`${prefix}-city`}>城市{kind === "dance" ? "（选填）" : ""}</label>
          <button type="button" className="place-control" onClick={() => void locate()} disabled={locating}>
            <span aria-hidden="true">📍</span> {locating ? "定位中…" : "定位"}
          </button>
        </div>
        <div className="place-city-row">
          <input id={`${prefix}-city`} type="text" placeholder="可手填城市" value={city}
            onChange={(event) => changeCity({ ...placeRef.current, city: event.target.value, province: undefined })} />
          <button type="button" className="place-control pick-city" ref={pickerButton} aria-expanded={picker.open}
            onClick={() => {
              setShowSuggestions(false);
              setPickerVisit((n) => n + 1);
              picker.setOpen(true);
            }}>
            选城市 <span aria-hidden="true">›</span>
          </button>
        </div>
        {recentCities.length ? (
          <div className="f-chips" aria-label="常用城市">
            {recentCities.map((recent) => <button key={recent} type="button" className={`f-chip${normalized === recent ? " on" : ""}`}
              onClick={() => chooseCity(recent)}>{recent}</button>)}
          </div>
        ) : null}
      </div>
      <div className="place-field">
        {address || showAddress ? (
          <>
            <label className="f-label" htmlFor={`${prefix}-address`}>详细地址（选填）</label>
            <div className="place-address-row">
              <input id={`${prefix}-address`} value={address} placeholder="街道、门牌号或商场楼层" maxLength={160}
                onChange={(event) => { edit({ ...place, address: event.target.value }); setAddressCity(""); }} />
              <button type="button" className="place-control" aria-label="清空详细地址" onClick={() => {
                edit({ ...place, address: "" });
                setAddressCity("");
                setShowAddress(false);
              }}>×</button>
            </div>
            {addressNeedsReview ? (
              <p className="place-note" role="status">城市已改，记得核对一下街道地址。</p>
            ) : null}
          </>
        ) : <button type="button" className="place-link add-address" onClick={() => setShowAddress(true)}>＋ 详细地址（选填）</button>}
      </div>
      {note ? <p className="place-note" role="status">{note}</p> : null}
      {picker.mount && pickerVisit > 0 ? createPortal(
        <CityPicker key={pickerVisit} initialProvince={province ?? CITY_PROV[normalized]} choose={chooseCity} back={closePicker} />,
        picker.mount,
      ) : null}
    </div>
  );
}
