import { useEffect, useRef, useState } from "react";
import type { ApiRequest, api } from "./api";
import navMap from "./assets/nav-map.png";
import { CITY_PROV } from "./data";
import { normalizeCity, parsePlaceShare, type PlaceResult } from "./places";
import { readPlaceClipboard, searchNativePlaces } from "./rpc";

type MapRequest = ApiRequest<typeof api, "openExternalMap">;
export type MapPlace = Omit<MapRequest, "app">;
export type PlaceTarget = { kind: "shop" | "dance"; fill: (place: PlaceResult) => void };

const mapApps = [
  { app: "apple", label: "苹果地图" },
  { app: "amap", label: "高德地图" },
  { app: "dianping", label: "大众点评" },
] as const;
const knownCities = Object.keys(CITY_PROV).sort((a, b) => b.length - a.length);

export function PlaceLookupSheet({ place, target, close, fill, open }: {
  place: MapPlace;
  target?: PlaceTarget;
  close: () => void;
  fill: (place: PlaceResult) => void;
  open: (request: MapRequest) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState(place.query);
  const [city, setCity] = useState(place.city ?? "");
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [reading, setReading] = useState(false);
  const [searchStatus, setSearchStatus] = useState("");
  const [pasteStatus, setPasteStatus] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState("");
  const placeLabel = target?.kind === "dance" ? "舞房" : "店名";
  const context = { city: normalizeCity(city), knownCities };

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  const search = async () => {
    if (!query.trim() || searching) return;
    setSearching(true);
    setSearchStatus("");
    setResults([]);
    try {
      const matches = await searchNativePlaces(query.trim(), context);
      if (!matches) setSearchStatus("请在 iPhone 上打开晓橙序使用地图搜索，也可以在这里粘贴分享文本。");
      else if (!matches.length) setSearchStatus("没找到这个地点，试试加上城市或街道。");
      else setResults(matches);
    } catch {
      setSearchStatus("地图暂时没搜到。可以换个关键词，或用剪贴板识别。");
    } finally {
      setSearching(false);
    }
  };

  const usePaste = (text: string, nativePlace?: PlaceResult) => {
    const picked = nativePlace ?? parsePlaceShare(text, knownCities, context.city);
    if (picked) {
      fill(picked);
      return;
    }
    setPasted(text);
    setPasteOpen(true);
    setPasteStatus(text.trim() ? "需要一段带地点名和地址的分享文字。" : "粘贴一段带地点名和地址的分享文字吧。");
  };

  const paste = async () => {
    if (reading) return;
    setReading(true);
    setPasteStatus("");
    try {
      const result = await readPlaceClipboard(context);
      usePaste(result.text, result.place);
    } catch {
      setPasteOpen(true);
      setPasteStatus("可以把分享文字粘贴到下面。");
    } finally {
      setReading(false);
    }
  };

  const externalPlace = target
    ? { query: query.trim(), city: context.city, address: query.trim() === place.query ? place.address : undefined }
    : place;
  const shownAddress = [...new Set([place.city, place.address].filter(Boolean))].join(" · ");

  return (
    <dialog
      ref={dialog}
      className="place-sheet"
      aria-labelledby="place-sheet-title"
      onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div className="place-sheet-paper">
        <header className="place-sheet-head">
          <img src={navMap} alt="" />
          <div>
            <h3 id="place-sheet-title" className="hand">{target ? "找个地方" : "打开地图"}</h3>
            {target ? <p>搜到的{target.kind === "dance" ? "舞房" : "店铺"}可以直接填进记录。</p> : null}
          </div>
          <button className="place-sheet-close" type="button" aria-label="关闭地点工具" onClick={close}>×</button>
        </header>
        {!target ? (
          <div className="place-readout">
            <strong>{place.query}</strong>
            {shownAddress ? <p>{shownAddress}</p> : null}
          </div>
        ) : (
          <>
            <form className="place-search" onSubmit={(e) => { e.preventDefault(); void search(); }}>
              <label className="place-section-label hand" htmlFor="place-query">地图里找一找</label>
              <div className="place-search-row">
                <input id="place-query" type="search" placeholder={`${placeLabel}或街道地址`} value={query} onChange={(e) => setQuery(e.target.value)} />
                <button type="submit" className="place-primary" disabled={!query.trim() || searching}>{searching ? "搜索中" : "搜索"}</button>
              </div>
              <input type="text" aria-label="搜索城市" placeholder="城市（选填，如深圳）" value={city} onChange={(e) => setCity(e.target.value)} />
            </form>
            {searchStatus ? <p className="place-note" role="status">{searchStatus}</p> : null}
            {results.length ? (
              <ul className="place-results" aria-label="地图搜索结果">
                {results.map((result) => (
                  <li key={`${result.name}-${result.subtitle}`}>
                    <button type="button" onClick={() => fill(result)}>
                      <span><strong>{result.name}</strong><small>{result.subtitle}</small></span>
                      <span className="place-use">填入</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="place-paste">
              <button type="button" className="place-paste-main" onClick={() => void paste()} disabled={reading}>
                {reading ? "读取中…" : "识别剪贴板"}
              </button>
              <button type="button" className="place-paste-toggle" aria-expanded={pasteOpen} onClick={() => setPasteOpen((value) => !value)}>
                {pasteOpen ? "收起" : "手动粘贴"}
              </button>
            </div>
            {pasteOpen ? (
              <div className="place-manual">
                <textarea aria-label="分享文字" rows={3} placeholder="在这里粘贴含名称和地址的分享文字" value={pasted} onChange={(e) => setPasted(e.target.value)} />
                <button className="place-primary" type="button" disabled={!pasted.trim()} onClick={() => usePaste(pasted)}>识别文字</button>
              </div>
            ) : null}
            {pasteStatus && pasteOpen ? <p className="place-note" role="status">{pasteStatus}</p> : null}
          </>
        )}
        <div className="place-external">
          <div className="place-section-label hand">{target ? "去外部地图" : "选择地图"}</div>
          <div className="place-external-row">
            {mapApps.map(({ app, label }) => (
              <button type="button" key={app} onClick={() => open({ ...externalPlace, app })}>
                {label}<span aria-hidden="true">↗</span>
              </button>
            ))}
          </div>
          {target ? <p className="place-note">从高德或点评复制分享文字，回来点「识别剪贴板」。</p> : null}
        </div>
      </div>
    </dialog>
  );
}
