import { useContext, useEffect, useState } from "react";
import { nextCatLine, type CatId } from "./cat-lines";
import { HapticContext } from "./haptic";

export function CatSticker({ cat, img, label, className = "", bubbleSide = "top" }: {
  cat: CatId;
  img: string;
  label: string;
  className?: string;
  bubbleSide?: "top" | "right";
}) {
  const haptic = useContext(HapticContext);
  const [pats, setPats] = useState(0);
  const [line, setLine] = useState("");

  useEffect(() => {
    if (!line) return;
    const timer = window.setTimeout(() => setLine(""), 2200);
    return () => window.clearTimeout(timer);
  }, [line]);

  return (
    <button
      type="button"
      className={`cat-sticker${bubbleSide === "right" ? " bubble-right" : ""}${className ? ` ${className}` : ""}`}
      data-cat={cat}
      aria-label={label}
      onClick={() => {
        haptic("light");
        setPats((n) => n + 1);
        setLine(nextCatLine(cat));
      }}
    >
      <span className="cat-idle"><img className={pats ? "pet" : undefined} key={pats} src={img} alt="" /></span>
      {line ? <span className="cat-bubble" aria-live="polite" key={`talk-${pats}`}>{line}</span> : null}
    </button>
  );
}
