"use client";

/**
 * Student code builder.
 *
 * A school can shape its own identifier: a short code (`KLA/26/0042`) or a long
 * one (`ST-BERNARDS-MAIN-2026-000042`). The pattern is a template with tokens;
 * the preview uses the real branch shortcode and current year, and the server
 * validates the same rule before saving. Existing codes are never rewritten.
 */

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, Loader2, RotateCcw, Save, Wand2 } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import {
  CODE_TOKENS,
  DEFAULT_CODE_PATTERN,
  DEFAULT_NUMBERING,
  MAX_PREFIX_LENGTH,
  numberingFor,
  previewNumber,
  validateNumberingRule,
} from "@/lib/domain/numbering";
import type { NumberingRule } from "@/lib/domain/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const PRESETS = [
  { label: "Short", pattern: "{prefix}/{yy}/{seq}", prefix: "SMS", padding: 4, hint: "SMS/26/0042" },
  { label: "Campus", pattern: "{prefix}-{branch}-{yy}-{seq}", prefix: "SMS", padding: 4, hint: "SMS-MAIN-26-0042" },
  { label: "Long", pattern: "{prefix}-{branch}-{year}-{seq}", prefix: "STBERNARDS", padding: 6, hint: "Long, readable code" },
  { label: "Year last", pattern: "{prefix}{branch}{seq}{year}", prefix: "KLA", padding: 3, hint: "KLA MAIN 042 2026" },
];

export function StudentCodes() {
  const { state, actor, enqueue, refresh, sync } = useApp();
  const canEdit = actor.role === "owner";
  const rule = useMemo(() => (state ? numberingFor(state).student : DEFAULT_NUMBERING.student), [state]);
  const [draft, setDraft] = useState<NumberingRule | null>(null);
  const [busy, setBusy] = useState(false);

  const value: NumberingRule = draft ?? rule;
  const branchShortcode =
    state?.branches.find((item) => item.isMain)?.shortcode ?? state?.branches[0]?.shortcode ?? "MAIN";
  const year = new Date().getFullYear();
  const preview = previewNumber(value, { branchShortcode, year });
  const error = validateNumberingRule(value);
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(rule);

  const set = <K extends keyof NumberingRule,>(key: K, next: NumberingRule[K]) => {
    setDraft((current) => ({ ...(current ?? rule), [key]: next }));
  };

  const applyPreset = (preset: (typeof PRESETS)[number]) => {
    setDraft({
      ...rule,
      prefix: preset.prefix,
      pattern: preset.pattern,
      padding: preset.padding,
      next: rule.next,
      useBranchShortcode: preset.pattern.includes("{branch}"),
      useYear: preset.pattern.includes("{year}"),
    });
  };

  const insertToken = (token: string) => {
    set("pattern", `${value.pattern ?? ""}${token}`);
  };

  const save = async () => {
    if (error) {
      toast.error(error);
      return;
    }
    setBusy(true);
    try {
      await enqueue({ type: "numbering.save", payload: { numbering: { student: value } } });
      toast.success(
        sync.online
          ? "Student code format saved. New students use it immediately."
          : "Saved on this device — the format syncs when you are back online.",
      );
      setDraft(null);
      await refresh();
    } catch {
      toast.error("Could not save the code format.");
    } finally {
      setBusy(false);
    }
  };

  if (!state) return null;

  return (
    <Card className="mt-4 max-w-2xl">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          Student codes
          <Badge variant="outline">{rule.pattern ? "Custom pattern" : "Classic layout"}</Badge>
        </CardTitle>
        <CardDescription>
          Design the identifier every new student receives. Existing admission numbers are never changed.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="rounded-xl border bg-muted/30 p-3">
          <div className="text-xs text-muted-foreground">Next code</div>
          <div className="mt-0.5 break-all font-mono text-lg font-semibold tracking-tight">{preview || "—"}</div>
          <div className="mt-1 text-xs text-muted-foreground">
            {preview.length} character{preview.length === 1 ? "" : "s"} · campus {branchShortcode} · {year}
          </div>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="code-pattern">Pattern</Label>
          <Input
            id="code-pattern"
            className="font-mono"
            value={value.pattern ?? ""}
            placeholder={DEFAULT_CODE_PATTERN}
            disabled={!canEdit}
            onChange={(event) => set("pattern", event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Leave empty to use the classic layout from the switches below. Include {"{seq}"} so every student is unique.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {CODE_TOKENS.map((token) => (
              <Button
                key={token.token}
                type="button"
                size="xs"
                variant="outline"
                disabled={!canEdit}
                title={token.hint}
                onClick={() => insertToken(token.token)}
              >
                <span className="font-mono">{token.token}</span>
                <span className="text-muted-foreground">{token.label}</span>
              </Button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((preset) => (
            <Button
              key={preset.label}
              type="button"
              size="xs"
              variant="secondary"
              disabled={!canEdit}
              title={preset.hint}
              onClick={() => applyPreset(preset)}
            >
              <Wand2 className="size-3.5" /> {preset.label}
            </Button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="grid gap-1.5">
            <Label htmlFor="code-prefix">School code</Label>
            <Input
              id="code-prefix"
              value={value.prefix}
              maxLength={MAX_PREFIX_LENGTH}
              disabled={!canEdit}
              onChange={(event) => set("prefix", event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="code-padding">Digits</Label>
            <Input
              id="code-padding"
              type="number"
              min={1}
              max={12}
              value={value.padding}
              disabled={!canEdit}
              onChange={(event) => set("padding", Number(event.target.value) || 1)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="code-next">Next number</Label>
            <Input
              id="code-next"
              type="number"
              min={1}
              value={value.next}
              disabled={!canEdit}
              onChange={(event) => set("next", Math.max(1, Number(event.target.value) || 1))}
            />
          </div>
        </div>

        {!value.pattern ? (
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={value.useBranchShortcode}
                disabled={!canEdit}
                onChange={(event) => set("useBranchShortcode", event.target.checked)}
              />
              Include campus code
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={value.useYear}
                disabled={!canEdit}
                onChange={(event) => set("useYear", event.target.checked)}
              />
              Include year
            </label>
          </div>
        ) : null}

        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => void save()} disabled={busy || !dirty || Boolean(error)}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Save />} Save code format
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => setDraft({ ...DEFAULT_NUMBERING.student })}
            >
              <RotateCcw /> Reset
            </Button>
            {dirty ? (
              <Button size="sm" variant="ghost" onClick={() => setDraft(null)} disabled={busy}>
                <Check /> Discard changes
              </Button>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Only the school owner can change the student code format.</p>
        )}
      </CardContent>
    </Card>
  );
}
