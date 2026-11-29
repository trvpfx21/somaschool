import type { PaletteId } from "@/lib/domain/types";

export const PALETTES: { id: PaletteId; label: string; accent: string }[] = [
  { id: "teal", label: "Teal", accent: "#0f766e" },
  { id: "blue", label: "Blue", accent: "#1d4ed8" },
  { id: "emerald", label: "Emerald", accent: "#047857" },
  { id: "violet", label: "Violet", accent: "#6d28d9" },
  { id: "amber", label: "Amber", accent: "#b45309" },
];

export function applyAccent(accent: string) {
  const root = document.documentElement;
  root.style.setProperty("--primary", accent);
  root.style.setProperty("--ring", accent);
  root.style.setProperty("--sidebar-primary", accent);
  root.style.setProperty("--chart-1", accent);
}
