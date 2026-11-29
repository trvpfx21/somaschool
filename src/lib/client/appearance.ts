/**
 * Appearance preferences are stored twice: locally (immediate, works offline
 * and survives refresh) and on the server through an appearance.save mutation
 * (so they follow the user to another device once synchronized).
 */

import type { ColorMode, PaletteId } from "@/lib/domain/types";
import { applyAccent, PALETTES } from "@/lib/theme/palettes";

const KEY = "somaschool:appearance";

export interface AppearanceLocal {
  colorMode: ColorMode;
  palette: PaletteId;
  accent: string;
}

export const DEFAULT_APPEARANCE: AppearanceLocal = {
  colorMode: "system",
  palette: "teal",
  accent: PALETTES[0].accent,
};

export function readStoredAppearance(): AppearanceLocal {
  if (typeof localStorage === "undefined") return DEFAULT_APPEARANCE;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    const parsed = JSON.parse(raw) as Partial<AppearanceLocal>;
    return {
      colorMode: parsed.colorMode ?? DEFAULT_APPEARANCE.colorMode,
      palette: parsed.palette ?? DEFAULT_APPEARANCE.palette,
      accent: parsed.accent ?? DEFAULT_APPEARANCE.accent,
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function storeAppearance(prefs: AppearanceLocal) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // storage may be unavailable (private mode); the theme still applies for this session
  }
}

export function applyAppearance(prefs: AppearanceLocal) {
  applyAccent(prefs.accent);
}

/** Inline bootstrap so the accent applies before React hydrates (no flash). */
export const APPEARANCE_BOOTSTRAP = `(function(){try{var raw=localStorage.getItem('${KEY}');if(!raw)return;var p=JSON.parse(raw);if(!p||!p.accent)return;var r=document.documentElement;r.style.setProperty('--primary',p.accent);r.style.setProperty('--ring',p.accent);r.style.setProperty('--sidebar-primary',p.accent);r.style.setProperty('--chart-1',p.accent);}catch(e){}})();`;
