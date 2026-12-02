import { useEffect, useRef } from "react";
import type { ApiRequest, api } from "./api";
import navMap from "./assets/nav-map.png";

type MapRequest = ApiRequest<typeof api, "openExternalMap">;
export type MapPlace = Omit<MapRequest, "app">;

const mapApps = [
  { app: "apple", label: "苹果地图" },
  { app: "amap", label: "高德地图" },
  { app: "dianping", label: "大众点评" },
] as const;

export function PlaceLookupSheet({ place, close, open }: {
  place: MapPlace;
  close: () => void;
  open: (request: MapRequest) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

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
          <h3 id="place-sheet-title" className="hand">打开地图</h3>
          <button className="place-sheet-close" type="button" aria-label="关闭地图菜单" onClick={close}>×</button>
        </header>
        <div className="place-readout">
          <strong>{place.query}</strong>
          {shownAddress ? <p>{shownAddress}</p> : null}
        </div>
        <div className="place-external place-external-row">
          {mapApps.map(({ app, label }) => (
            <button type="button" key={app} onClick={() => open({ ...place, app })}>
              {label}<span aria-hidden="true">↗</span>
            </button>
          ))}
        </div>
      </div>
    </dialog>
  );
}
