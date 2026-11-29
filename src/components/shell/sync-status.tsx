"use client";

/**
 * The synchronization indicator. It always distinguishes the states the
 * product promises: offline/paused, pending, syncing, failed, conflict and
 * synchronized — with a retry action for failures.
 */

import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { mutationLabel, syncStatusLabel } from "@/lib/domain/labels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function formatTime(value: string | null) {
  if (!value) return "not yet";
  return new Date(value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

export function SyncStatus() {
  const { sync, retry, togglePause, refresh } = useApp();

  const state: "connecting" | "offline" | "failed" | "conflict" | "syncing" | "pending" | "synced" =
    sync.online === null
      ? "connecting"
      : !sync.online || sync.paused
        ? "offline"
        : sync.failed > 0
          ? "failed"
          : sync.conflicts > 0
            ? "conflict"
            : sync.syncing
              ? "syncing"
              : sync.pending > 0
                ? "pending"
                : "synced";

  const config = {
    connecting: {
      icon: <Loader2 className="size-3.5 animate-spin" />,
      label: "Connecting",
      className: "border-border bg-muted text-muted-foreground",
    },
    offline: {
      icon: <WifiOff className="size-3.5" />,
      label: sync.paused ? "Sync paused" : "Offline",
      className: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
    },
    syncing: {
      icon: <Loader2 className="size-3.5 animate-spin" />,
      label: "Syncing",
      className: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400",
    },
    pending: {
      icon: <CloudUpload className="size-3.5" />,
      label: `${sync.pending} pending`,
      className: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
    },
    failed: {
      icon: <AlertTriangle className="size-3.5" />,
      label: `${sync.failed} failed`,
      className: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400",
    },
    conflict: {
      icon: <AlertTriangle className="size-3.5" />,
      label: `${sync.conflicts} conflict${sync.conflicts === 1 ? "" : "s"}`,
      className: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-400",
    },
    synced: {
      icon: <CheckCircle2 className="size-3.5" />,
      label: "Synced",
      className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    },
  }[state];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" size="sm" aria-label={`Synchronization status: ${config.label}`}>
            <span className={config.className}>{config.icon}</span>
            <span className="hidden sm:inline">{config.label}</span>
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="flex items-center justify-between gap-2">
          <span>Synchronization</span>
          <span className="text-xs font-normal text-muted-foreground">{formatTime(sync.lastSyncedAt)}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <div className="px-2 py-1.5 text-xs text-muted-foreground">
          {sync.online === null
            ? "Checking the connection…"
            : sync.online
              ? sync.paused
                ? "Sync is paused. Queued changes stay safely on this device."
                : "Connected. Queued changes upload automatically."
              : "No connection. Records below stay on this device until you are back online."}
        </div>
        {sync.items.length > 0 && (
          <div className="max-h-56 overflow-y-auto px-2 py-1">
            {sync.items.map((item) => (
              <div key={item.id} className="flex items-start gap-2 border-b py-1.5 text-xs last:border-0">
                <Badge
                  variant="outline"
                  className={
                    item.status === "failed"
                      ? "border-red-500/40 text-red-600"
                      : item.status === "conflict"
                        ? "border-violet-500/40 text-violet-600"
                        : item.status === "syncing"
                          ? "border-blue-500/40 text-blue-600"
                          : "border-amber-500/40 text-amber-700"
                  }
                >
                  {syncStatusLabel(item.status)}
                </Badge>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{mutationLabel(item.type)}</div>
                  {item.error ? <div className="text-red-600 dark:text-red-400">{item.error}</div> : null}
                </div>
              </div>
            ))}
          </div>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void retry(undefined, { dropVersionCheck: false })}>
          <RefreshCw /> Retry everything
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void refresh()}>
          <CloudUpload /> Refresh records
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void togglePause()}>
          {sync.paused ? <Play /> : <Pause />} {sync.paused ? "Resume sync" : "Pause sync"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
