"use client";

/**
 * School settings: the owner edits the school profile (name, contact details,
 * branding, defaults). Saved through the school.update mutation, which the
 * engine restricts to the owner role, so non-owners see a read-only view.
 */

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ImagePlus, Loader2, Save, Trash2 } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { StudentCodes } from "@/components/settings/student-codes";

const FIELDS: { key: "shortName" | "name" | "phone" | "email" | "address" | "district" | "timezone" | "currency" | "brandColor"; label: string; type?: string; placeholder?: string }[] = [
  { key: "shortName", label: "Short name" },
  { key: "name", label: "Full name" },
  { key: "phone", label: "Phone", type: "tel" },
  { key: "email", label: "Email", type: "email" },
  { key: "address", label: "Address", placeholder: "Street, town" },
  { key: "district", label: "District" },
  { key: "timezone", label: "Timezone", placeholder: "Africa/Kampala" },
  { key: "currency", label: "Currency", placeholder: "UGX" },
  { key: "brandColor", label: "Brand colour", type: "color" },
];

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const LOGO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export default function SettingsPage() {
  const { state, actor, enqueue, sync } = useApp();
  const isOwner = actor.role === "owner";
  const [saving, setSaving] = useState(false);
  // Local edits layered over the synchronized profile: server refreshes flow
  // into the form without discarding in-progress typing.
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  // Pending badge change: null = nothing pending, "" = remove, data URL = new logo.
  const [logoDraft, setLogoDraft] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const logoInput = useRef<HTMLInputElement>(null);

  const baseForm = useMemo<Record<string, string>>(() => {
    const next: Record<string, string> = {};
    if (state) {
      const school = state.school as unknown as Record<string, unknown>;
      for (const field of FIELDS) next[field.key] = String(school[field.key] ?? "");
    }
    return next;
  }, [state]);
  const form = { ...baseForm, ...overrides };
  const dirty = FIELDS.some(
    (field) => overrides[field.key] !== undefined && overrides[field.key] !== baseForm[field.key],
  );

  if (!state) {
    return (
      <div className="grid gap-3">
        <PageHeader title="School settings" />
        <EmptyState title="Loading settings…" />
      </div>
    );
  }

  const set = (key: string, value: string) => {
    setOverrides((current) => ({ ...current, [key]: value }));
  };

  const save = async () => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {};
      for (const field of FIELDS) payload[field.key] = form[field.key];
      await enqueue({ type: "school.update", payload });
      toast.success(
        sync.online
          ? "School settings saved."
          : "Saved on this device — settings sync when you are back online.",
      );
    } finally {
      setSaving(false);
    }
  };

  const terms = state.terms.filter((item) => item.academicYearId === state.school.academicYearId);
  const serverLogo = state.school.logoDataUrl ?? "";
  const logoPreview = logoDraft !== null ? logoDraft : serverLogo;
  const logoDirty = logoDraft !== null && logoDraft !== serverLogo;

  const pickLogo = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) {
      toast.error("Use a JPEG, PNG, WebP or GIF image.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      toast.error("The badge must be 2 MB or smaller.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setLogoDraft(String(reader.result ?? ""));
    reader.onerror = () => toast.error("Could not read that image file.");
    reader.readAsDataURL(file);
  };

  const saveLogo = async () => {
    if (logoDraft === null) return;
    setLogoBusy(true);
    try {
      await enqueue({ type: "school.update", payload: { logoDataUrl: logoDraft } });
      toast.success(
        sync.online
          ? "School badge saved."
          : "Saved on this device — the badge syncs when you are back online.",
      );
      setLogoDraft(null);
    } catch {
      toast.error("Could not save the badge.");
    } finally {
      setLogoBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="School settings" description="Profile, branding and academic defaults.">
        {isOwner && dirty && (
          <Button size="sm" onClick={() => void save()} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Save />} Save changes
          </Button>
        )}
      </PageHeader>

      {!isOwner && (
        <p className="mb-4 text-sm text-muted-foreground">
          Only the school owner can change these settings — you can view them here.
        </p>
      )}

      <div className="max-w-2xl rounded-xl border bg-card p-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map((field) => (
            <div key={field.key} className={`grid gap-1.5 ${field.key === "name" ? "sm:col-span-2" : ""}`}>
              <Label htmlFor={`school-${field.key}`}>{field.label}</Label>
              <Input
                id={`school-${field.key}`}
                type={field.type ?? "text"}
                value={form[field.key] ?? ""}
                placeholder={field.placeholder}
                disabled={!isOwner}
                onChange={(event) => set(field.key, event.target.value)}
              />
            </div>
          ))}
        </div>

        <Separator className="my-4" />

        <div className="grid gap-3">
          <div>
            <h2 className="text-sm font-semibold">School badge</h2>
            <p className="text-xs text-muted-foreground">
              Shown in the header and printed on report cards. JPEG, PNG, WebP or GIF up to 2 MB.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {logoPreview ? (
              // eslint-disable-next-line @next/next/no-img-element -- data URLs are local, a Next Image loader would re-encode them
              <img
                src={logoPreview}
                alt="School badge preview"
                className="size-16 rounded-lg border bg-background object-contain"
              />
            ) : (
              <div className="flex size-16 items-center justify-center rounded-lg border border-dashed text-muted-foreground">
                <ImagePlus className="size-5" />
              </div>
            )}
            {isOwner && (
              <div className="flex flex-wrap gap-2">
                <input ref={logoInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={pickLogo} />
                <Button size="sm" variant="outline" onClick={() => logoInput.current?.click()} disabled={logoBusy}>
                  <ImagePlus /> {logoPreview ? "Replace badge" : "Upload badge"}
                </Button>
                {logoPreview && (
                  <Button size="sm" variant="ghost" onClick={() => setLogoDraft("")} disabled={logoBusy}>
                    <Trash2 /> Remove
                  </Button>
                )}
                {logoDirty && (
                  <Button size="sm" onClick={() => void saveLogo()} disabled={logoBusy}>
                    {logoBusy ? <Loader2 className="size-4 animate-spin" /> : <Save />} Save badge
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>

        <Separator className="my-4" />

        <div className="grid gap-3 text-sm">
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Academic year</span>
            <span className="font-medium">
              {state.academicYears.find((item) => item.id === state.school.academicYearId)?.name ?? "Not set"}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Current term</span>
            <span className="font-medium">
              {terms.find((item) => item.id === state.school.termId)?.name ?? "Not set"}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Storage backend (for support)</span>
            <Badge variant="outline">{state.powersyncConfigured ? "Sync service configured" : "This device + server copy"}</Badge>
          </div>
        </div>
      </div>

      <StudentCodes />
    </div>
  );
}
