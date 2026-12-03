import { createContext } from "react";
import type { HapticStyle } from "./rpc";

export const HapticContext = createContext<(style: HapticStyle) => void>(() => {});
