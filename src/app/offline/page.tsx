import { WifiOff } from "lucide-react";

export const metadata = {
  title: "Offline — SomaSchool",
  robots: { index: false },
};

/**
 * Fallback for navigations that fail with no cached copy (first visit while
 * offline). Keep it fully static: no data hooks, no store — it must render
 * from the service worker precache alone.
 */
export default function OfflinePage() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <span className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary">
        <WifiOff className="size-7" />
      </span>
      <h1 className="text-xl font-semibold">You are offline</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        This page has not been cached on this device yet. Once you have signed in and
        opened the app online, SomaSchool keeps working offline — your changes are
        queued locally and synchronize when the connection returns.
      </p>
      {/* A plain navigation lets the service worker retry the network. */}
      <a
        href="/dashboard"
        className="rounded-lg border px-4 py-2 text-sm font-medium transition-colors hover:bg-accent"
      >
        Try again
      </a>
    </main>
  );
}
