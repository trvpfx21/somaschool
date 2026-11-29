/**
 * Route-level loading screen shown while a page segment streams in. It mirrors
 * the shape of a typical screen (header, stat row, cards) so the layout does not
 * jump when the real content arrives.
 */
export default function AppLoading() {
  return (
    <div className="animate-fade-up" aria-busy="true" aria-live="polite">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-2">
          <div className="h-5 w-44 rounded-md shimmer" />
          <div className="h-3.5 w-72 rounded-md shimmer" />
        </div>
        <div className="h-8 w-28 rounded-lg shimmer" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="rounded-xl border bg-card p-4 ring-1 ring-foreground/5">
            <div className="h-3 w-24 rounded shimmer" />
            <div className="mt-2.5 h-7 w-16 rounded-md shimmer" />
            <div className="mt-2 h-3 w-32 rounded shimmer" />
          </div>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {[0, 1].map((card) => (
          <div key={card} className="rounded-xl border bg-card p-4 ring-1 ring-foreground/5">
            <div className="h-4 w-40 rounded shimmer" />
            <div className="mt-4 grid gap-2.5">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="h-9 rounded-lg shimmer" />
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6 flex items-center justify-center gap-2.5 text-sm text-muted-foreground">
        <span className="flex items-end gap-1" aria-hidden="true">
          {[0, 1, 2].map((bar) => (
            <span
              key={bar}
              className="w-1.5 rounded-full bg-primary/70 animate-bounce"
              style={{ height: 10 + bar * 5, animationDelay: `${bar * 120}ms` }}
            />
          ))}
        </span>
        Loading your school…
      </div>
    </div>
  );
}
