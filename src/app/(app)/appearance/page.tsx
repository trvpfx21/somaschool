"use client";

/**
 * Appearance: colour mode, accent palette and interface density. Choices are
 * applied and persisted locally first (instant, offline-safe) and mirrored to
 * the server through appearance.save so they follow the user across devices
 * once synchronized.
 */

import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Check, LayoutGrid, Monitor, Moon, Rows3, Sun } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import {
  applyAppearance,
  DEFAULT_APPEARANCE,
  readStoredAppearance,
  storeAppearance,
  type AppearanceLocal,
} from "@/lib/client/appearance";
import { PALETTES } from "@/lib/theme/palettes";
import { cn } from "cn";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";

const DENSITIES: { value: "comfortable" | "compact"; label: string; hint: string }[] = [
  { value: "comfortable", label: "Comfortable", hint: "Roomier rows and controls" },
  { value: "compact", label: "Compact", hint: "More rows on screen" },
];

export default function AppearancePage() {
  const { enqueue } = useApp();
  const { theme, setTheme } = useTheme();
  const [prefs, setPrefs] = useState<AppearanceLocal>(DEFAULT_APPEARANCE);
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");

  useEffect(() => {
    let alive = true;
    // localStorage can only be read after hydration; deferring a microtask
    // avoids a synchronous cascading render inside the effect commit.
    queueMicrotask(() => {
      if (!alive) return;
      const stored = readStoredAppearance();
      setPrefs(stored);
      const storedDensity = localStorage.getItem("somaschool:density");
      if (storedDensity === "compact" || storedDensity === "comfortable") setDensity(storedDensity);
    });
    return () => {
      alive = false;
    };
  }, []);

  const update = (next: AppearanceLocal) => {
    setPrefs(next);
    storeAppearance(next);
    applyAppearance(next);
    if (next.colorMode !== theme) setTheme(next.colorMode);
    // Mirror to the server so the preference follows the account.
    void enqueue({ type: "appearance.save", payload: { ...next } }).then(() => {
      toast.success("Appearance saved.");
    });
  };

  const setColorMode = (colorMode: AppearanceLocal["colorMode"]) => update({ ...prefs, colorMode });
  const setPalette = (palette: AppearanceLocal["palette"], accent: string) =>
    update({ ...prefs, palette, accent });

  const modeOptions = [
    { value: "light" as const, label: "Light", icon: Sun },
    { value: "dark" as const, label: "Dark", icon: Moon },
    { value: "system" as const, label: "System", icon: Monitor },
  ];

  return (
    <div>
      <PageHeader
        title="Appearance"
        description="Theme, accent colour and density for this account."
      />

      <div className="grid max-w-3xl gap-6">
        <section>
          <h2 className="mb-2 text-sm font-medium">Colour mode</h2>
          <div className="grid grid-cols-3 gap-2">
            {modeOptions.map((option) => {
              const Icon = option.icon;
              const active = (theme ?? "system") === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setColorMode(option.value)}
                  data-on={active}
                  className={cn(
                    "flex flex-col items-center gap-2 rounded-xl border p-4 text-sm transition-colors",
                    "data-[on=true]:border-primary data-[on=true]:bg-primary/5 data-[on=true]:font-medium",
                    "hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 outline-none",
                  )}
                >
                  <Icon className="size-5" />
                  {option.label}
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-medium">Accent colour</h2>
          <div className="flex flex-wrap gap-2">
            {PALETTES.map((palette) => {
              const active = prefs.palette === palette.id;
              return (
                <button
                  key={palette.id}
                  type="button"
                  onClick={() => setPalette(palette.id, palette.accent)}
                  data-on={active}
                  aria-pressed={active}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition-colors",
                    "data-[on=true]:border-primary data-[on=true]:bg-primary/5",
                    "hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 outline-none",
                  )}
                >
                  <span
                    className="grid size-5 place-items-center rounded-full text-white"
                    style={{ backgroundColor: palette.accent }}
                  >
                    {active && <Check className="size-3" />}
                  </span>
                  {palette.label}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Stored on this device immediately and synchronized to your account.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-medium">Density</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {DENSITIES.map((option) => {
              const active = density === option.value;
              const Icon = option.value === "compact" ? Rows3 : LayoutGrid;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    setDensity(option.value);
                    localStorage.setItem("somaschool:density", option.value);
                    document.documentElement.dataset.density = option.value;
                    toast.success(`Density set to ${option.label.toLowerCase()}.`);
                  }}
                  data-on={active}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border p-4 text-left transition-colors",
                    "data-[on=true]:border-primary data-[on=true]:bg-primary/5",
                    "hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 outline-none",
                  )}
                >
                  <Icon className="size-5 shrink-0" />
                  <span>
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="block text-xs text-muted-foreground">{option.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <Button
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={() => {
              const reset = DEFAULT_APPEARANCE;
              setPrefs(reset);
              storeAppearance(reset);
              applyAppearance(reset);
              setTheme(reset.colorMode);
              localStorage.removeItem("somaschool:density");
              setDensity("comfortable");
              delete document.documentElement.dataset.density;
              void enqueue({ type: "appearance.save", payload: { ...reset } });
              toast.success("Appearance reset to defaults.");
            }}
          >
            Reset to defaults
          </Button>
        </section>
      </div>
    </div>
  );
}
