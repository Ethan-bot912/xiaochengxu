import { useContext, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { todayIso, type Dance, type Mood } from "./appTypes";
import { MapPlaceContext } from "./AppWidgets";
import { DANCE_DURATIONS, DANCE_STYLES, MOOD_FACES } from "./data";
import { MAX_FORM_PHOTOS, PhotoMultiPicker, type DraftPhoto } from "./FormControls";
import { HapticContext } from "./haptic";
import { LocationFields, useFormPlace } from "./LocationFields";
import { normalizeCity as normCity } from "./places";

const defaultDanceStyle = "编舞";
const defaultDanceMinutes = 120;

export function DanceForm({
  editDance,
  onSaved,
  setDirty,
  showToast,
}: {
  editDance?: Dance;
  onSaved: () => void;
  setDirty: (d: boolean) => void;
  showToast: (m: string) => void;
}) {
  const haptic = useContext(HapticContext);
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const openMap = useContext(MapPlaceContext)!;
  const { place, setPlace, setDefaultCity, dirty: placeDirty } = useFormPlace({
    name: editDance?.studio ?? "",
    city: editDance ? normCity(editDance.city) || editDance.city : "",
    address: editDance?.address ?? "",
  });
  const { name: studio, city, address } = place;
  const [style, setStyle] = useState(editDance?.style || defaultDanceStyle);
  const [minutes, setMinutes] = useState(editDance?.minutes ?? defaultDanceMinutes);
  const [initialDate] = useState(() => editDance?.date ?? todayIso());
  const [date, setDate] = useState(initialDate);
  const [timeText, setTimeText] = useState(editDance?.timeText ?? "");
  const [note, setNote] = useState(editDance?.note ?? "");
  const [keptPhotos, setKeptPhotos] = useState<string[]>(() => editDance?.photoUrls ?? []);
  const [newPhotos, setNewPhotos] = useState<DraftPhoto[]>([]);
  const [moreOpen, setMoreOpen] = useState(!!editDance);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const initialPhotos = editDance?.photoUrls ?? [];
    const photosDirty =
      keptPhotos.length !== initialPhotos.length ||
      keptPhotos.some((u, i) => u !== initialPhotos[i]) ||
      newPhotos.length > 0;
    setDirty(
      placeDirty ||
        style !== (editDance?.style || defaultDanceStyle) ||
        minutes !== (editDance?.minutes ?? defaultDanceMinutes) ||
        date !== initialDate ||
        timeText.trim() !== (editDance?.timeText ?? "").trim() ||
        note.trim() !== (editDance?.note ?? "").trim() ||
        photosDirty,
    );
  }, [placeDirty, style, minutes, date, initialDate, timeText, note, keptPhotos, newPhotos, setDirty, editDance]);

  const studios = useMemo(
    () => [...new Set((state.data?.dances ?? []).map((d) => d.studio).filter(Boolean))].slice(0, 6),
    [state.data],
  );

  const recentCities = useMemo(
    () => [...new Set((state.data?.dances ?? []).map((d) => normCity(d.city)).filter(Boolean))].slice(0, 8),
    [state.data],
  );

  const addMut = useMutation({
    mutationFn: (args: Parameters<typeof api.addDance>[0]) => api.addDance(args),
    onSuccess: () => {
      haptic("success");
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("记好啦，今天也辛苦咯");
      onSaved();
    },
    onError: () => setError("没存上，再试一次呀"),
  });
  const updateMut = useMutation({
    mutationFn: (args: Parameters<typeof api.updateDance>[0]) => api.updateDance(args),
    onSuccess: () => {
      haptic("success");
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("改好啦");
      onSaved();
    },
    onError: () => setError("没存上，再试一次呀"),
  });
  const mut = editDance ? updateMut : addMut;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!date) {
          setError("选一下日期呀");
          return;
        }
        if (city.trim() && !normCity(city)) {
          setError("城市填地级市，区和街道可以写进地址");
          return;
        }
        const uploaded = newPhotos.map((p) => ({ base64: p.b64, type: p.type }));
        if (editDance) {
          updateMut.mutate({
            id: editDance.id,
            date,
            minutes,
            studio: studio.trim(),
            city: normCity(city),
            address: address.trim(),
            style,
            timeText: timeText.trim(),
            note: note.trim(),
            keptPhotoUrls: keptPhotos,
            newPhotos: uploaded,
          });
        } else {
          addMut.mutate({
            date,
            minutes,
            studio: studio.trim(),
            city: normCity(city),
            address: address.trim(),
            style,
            timeText: timeText.trim(),
            note: note.trim(),
            photos: uploaded,
          });
        }
      }}
    >
      <h3 className="hand">{editDance ? "改一改" : "记一次跳舞"}</h3>
      <p className="sheet-hint">{editDance ? "把记错的地方改过来就好。" : "舞房、舞种都给你备好啦，点两下就行。"}</p>
      <LocationFields prefix="dance" kind="dance" place={place} recentNames={studios} recentCities={recentCities}
        openMap={openMap} showToast={showToast} setDefaultCity={setDefaultCity}
        change={(next) => { setPlace(next); setError(null); }} />
      <span className="f-label">舞种</span>
      <div className="f-chips" role="group" aria-label="选舞种" style={{ marginTop: 0 }}>
        {DANCE_STYLES.map((s) => (
          <button
            key={s}
            type="button"
            className={`f-chip${style === s ? " on" : ""}`}
            aria-pressed={style === s}
            onClick={() => { if (s !== style) { setDirty(true); setStyle(s); } }}
          >
            {s}
          </button>
        ))}
      </div>
      <span className="f-label">跳了多久</span>
      <div className="f-chips" role="group" aria-label="跳了多久" style={{ marginTop: 0 }}>
        {DANCE_DURATIONS.map((d) => (
          <button
            key={d.minutes}
            type="button"
            className={`f-chip${minutes === d.minutes ? " on" : ""}`}
            aria-pressed={minutes === d.minutes}
            onClick={() => { if (d.minutes !== minutes) { setDirty(true); setMinutes(d.minutes); } }}
          >
            {d.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className={`more-toggle${moreOpen ? " open" : ""}`}
        aria-expanded={moreOpen}
        onClick={() => setMoreOpen((v) => !v)}
      >
        更多：日期、时间、照片 <span className="chev">▾</span>
      </button>
      {moreOpen ? (
        <div>
          <label className="f-label" htmlFor="dDate">
            日期
          </label>
          <input id="dDate" type="date" value={date} max={todayIso()} onChange={(e) => { setDirty(true); setDate(e.target.value); }} />
          <label className="f-label" htmlFor="dTime">
            时间段（可不写）
          </label>
          <input
            id="dTime"
            type="text"
            placeholder="20:00–22:00"
            value={timeText}
            onChange={(e) => setTimeText(e.target.value)}
          />
          <label className="f-label" htmlFor="dNote">
            小备注（可不写）
          </label>
          <input
            id="dNote"
            type="text"
            placeholder="今天练了啥"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <span className="f-label">练舞照片（可选，点详情才看，最多 {MAX_FORM_PHOTOS} 张）</span>
          <PhotoMultiPicker
            inputId="dPhotos"
            keptPhotos={keptPhotos}
            newPhotos={newPhotos}
            onRemoveKept={(i) => setKeptPhotos((prev) => prev.filter((_, idx) => idx !== i))}
            onRemoveNew={(i) => setNewPhotos((prev) => prev.filter((_, idx) => idx !== i))}
            onAddPhotos={(added) => setNewPhotos((prev) => [...prev, ...added].slice(0, MAX_FORM_PHOTOS - keptPhotos.length))}
            showToast={showToast}
          />
        </div>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="sheet-done" disabled={mut.isPending}>
        {editDance ? "改好啦" : "记好啦"}
      </button>
    </form>
  );
}

export function MoodForm({
  editMood,
  onSaved,
  setDirty,
  showToast,
}: {
  editMood?: Mood;
  onSaved: () => void;
  setDirty: (d: boolean) => void;
  showToast: (m: string) => void;
}) {
  const haptic = useContext(HapticContext);
  const queryClient = useQueryClient();
  const [word, setWord] = useState<string | null>(editMood?.word ?? null);
  const [note, setNote] = useState(editMood?.note ?? "");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDirty(word !== (editMood?.word ?? null) || note.trim() !== (editMood?.note ?? "").trim());
  }, [word, note, setDirty, editMood]);
  const addMut = useMutation({
    mutationFn: (args: Parameters<typeof api.addMood>[0]) => api.addMood(args),
    onSuccess: () => {
      haptic("success");
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("收好啦，今天也辛苦咯");
      onSaved();
    },
    onError: () => setError("没存上，再试一次呀"),
  });
  const updateMut = useMutation({
    mutationFn: (args: Parameters<typeof api.updateMood>[0]) => api.updateMood(args),
    onSuccess: () => {
      haptic("success");
      queryClient.invalidateQueries({ queryKey: ["state"] });
      showToast("改好啦");
      onSaved();
    },
    onError: () => setError("没存上，再试一次呀"),
  });
  const mut = editMood ? updateMut : addMut;
  const pickedFace = MOOD_FACES.find((f) => f.word === word);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!word) {
          setError("先点一颗小橙呀");
          return;
        }
        if (editMood) {
          updateMut.mutate({ id: editMood.id, date: editMood.date, word, note: note.trim() });
        } else {
          addMut.mutate({ date: todayIso(), word, note: note.trim() });
        }
      }}
    >
      <h3 className="hand">{editMood ? "改一改" : "补一句心情"}</h3>
      <p className="sheet-hint">{editMood ? "把记错的地方改过来就好。" : "想写就写一句，不写也成。"}</p>
      <div className="mood-pick-row" role="group" aria-label="选心情">
        {MOOD_FACES.map((f) => (
          <button
            key={f.word}
            type="button"
            className={`mood-btn${word === f.word ? " picked" : ""}`}
            aria-label={`心情：${f.word}`}
            aria-pressed={word === f.word}
            onClick={() => { if (word !== f.word) haptic("selection"); setWord(f.word); }}
          >
            <img className="blend" src={f.img} alt={f.word} />
          </button>
        ))}
      </div>
      <p className="mood-pick-word" role="status">
        {pickedFace ? (
          <>
            今天是 <b>{pickedFace.word}</b> 的一颗小橙。
          </>
        ) : (
          "点一颗今天的小橙"
        )}
      </p>
      <label className="f-label" htmlFor="mNote">
        一句话（可留空）
      </label>
      <input
        id="mNote"
        type="text"
        placeholder="一句话，可留空"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="sheet-done" disabled={mut.isPending}>
        {editMood ? "改好啦" : "记好啦"}
      </button>
    </form>
  );
}
