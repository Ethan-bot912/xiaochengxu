import { useContext } from "react";
import { HapticContext } from "./haptic";

// ---------- 表单面板 ----------
export function StarRow({
  value,
  onChange,
  idPrefix,
}: {
  value: number;
  onChange: (n: number) => void;
  idPrefix: string;
}) {
  const haptic = useContext(HapticContext);
  return (
    <div className="star-row show" role="group" aria-label="打星">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          id={`${idPrefix}-${n}`}
          aria-label={`${n} 星`}
          aria-pressed={value === n}
          className={n <= value ? "lit" : undefined}
          onClick={() => { if (n !== value) haptic("selection"); onChange(n); }}
        >
          ★
        </button>
      ))}
    </div>
  );
}

async function fileToPhoto(file: File): Promise<{ b64: string; type: string; preview: string }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 800 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const c2d = canvas.getContext("2d");
  if (!c2d) throw new Error("canvas unavailable");
  c2d.drawImage(bmp, 0, 0, w, h);
  const url = canvas.toDataURL("image/jpeg", 0.8);
  return { b64: url.split(",")[1] ?? "", type: "image/jpeg", preview: url };
}

export type DraftPhoto = { b64: string; type: string; preview: string };
export const MAX_FORM_PHOTOS = 6;

export function PhotoMultiPicker({
  inputId,
  keptPhotos,
  newPhotos,
  onRemoveKept,
  onRemoveNew,
  onAddPhotos,
  showToast,
}: {
  inputId: string;
  keptPhotos: string[];
  newPhotos: DraftPhoto[];
  onRemoveKept: (index: number) => void;
  onRemoveNew: (index: number) => void;
  onAddPhotos: (added: DraftPhoto[]) => void;
  showToast: (m: string) => void;
}) {
  const total = keptPhotos.length + newPhotos.length;
  const remaining = Math.max(0, MAX_FORM_PHOTOS - total);
  return (
    <div className="photo-grid">
      {keptPhotos.map((url, i) => (
        <div key={`k-${i}-${url}`} className="photo-grid-thumb">
          <img src={url} alt={`已保存的第${i + 1}张照片`} />
          <button
            type="button"
            className="photo-grid-remove"
            aria-label={`去掉第${i + 1}张照片`}
            onClick={() => onRemoveKept(i)}
          >
            ×
          </button>
        </div>
      ))}
      {newPhotos.map((p, i) => (
        <div key={`n-${i}`} className="photo-grid-thumb">
          <img src={p.preview} alt={`新选的第${i + 1}张照片预览`} />
          <button
            type="button"
            className="photo-grid-remove"
            aria-label={`去掉新选的第${i + 1}张照片`}
            onClick={() => onRemoveNew(i)}
          >
            ×
          </button>
        </div>
      ))}
      {remaining > 0 ? (
        <label className="photo-grid-thumb add" htmlFor={inputId} aria-label={`添加照片，还能选${remaining}张`}>
          ＋
          <input
            id={inputId}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []).slice(0, remaining);
              e.target.value = "";
              if (files.length === 0) return;
              void Promise.allSettled(files.map(fileToPhoto)).then((results) => {
                const ok = results
                  .filter((r): r is PromiseFulfilledResult<DraftPhoto> => r.status === "fulfilled")
                  .map((r) => r.value);
                if (ok.length < results.length) showToast("有照片读不出来，已跳过");
                if (ok.length > 0) onAddPhotos(ok);
              });
            }}
          />
        </label>
      ) : null}
    </div>
  );
}
