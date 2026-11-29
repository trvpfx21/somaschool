"use client";

/**
 * Uganda insights card: the Python service's read-only summary of the school,
 * plus the Ministry of Education term dates for the current calendar year.
 * When the Python service is not running the card says so instead of breaking
 * the dashboard.
 */

import { useEffect, useState } from "react";
import { CalendarDays, ServerCrash, Sparkles } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

interface Summary {
  school: { name: string };
  academicYear: { name: string; startsOn: string; endsOn: string } | null;
  counts: {
    students: number;
    activeStudents: number;
    staff: number;
    classes: number;
    subjects: number;
    libraryPublished: number;
    libraryPending: number;
  };
}

interface Insights {
  available: boolean;
  reason?: string;
  summary?: Summary;
  calendar?: { year: number; terms: { name: string; startsOn: string; endsOn: string }[] };
}

function shortDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function UgandaInsights() {
  const [data, setData] = useState<Insights | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/insights")
      .then((response) => response.json())
      .then((payload: Insights) => {
        if (!cancelled) setData(payload);
      })
      .catch(() => {
        if (!cancelled) setData({ available: false, reason: "offline" });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!data) {
    return (
      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="size-4" /> Uganda insights
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </CardContent>
      </Card>
    );
  }

  if (!data.available) {
    return (
      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ServerCrash className="size-4" /> Uganda insights
          </CardTitle>
          <CardDescription>
            {data.reason === "no-school"
              ? "The insight service has no record for this school yet."
              : "Start the Python service (npm run api:dev) to see term dates and school insight here."}
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const summary = data.summary!;
  const terms = data.calendar?.terms ?? [];

  return (
    <Card className="hover-lift mt-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Sparkles className="size-4 text-primary" /> Uganda insights
        </CardTitle>
        <CardDescription>
          Read from the Python service · {summary.academicYear ? `academic year ${summary.academicYear.name}` : "no current year"}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        <div className="grid grid-cols-2 gap-3">
          {[
            { label: "Active students", value: summary.counts.activeStudents },
            { label: "Staff", value: summary.counts.staff },
            { label: "Classes", value: summary.counts.classes },
            { label: "Published material", value: summary.counts.libraryPublished },
          ].map((stat) => (
            <div key={stat.label} className="rounded-lg border bg-muted/30 p-3">
              <div className="text-xs text-muted-foreground">{stat.label}</div>
              <div className="text-lg font-semibold tabular-nums">{stat.value}</div>
            </div>
          ))}
        </div>
        <div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <CalendarDays className="size-3.5" /> Ministry terms · {data.calendar?.year}
          </div>
          <ul className="mt-2 grid gap-1.5">
            {terms.map((term) => (
              <li key={term.name} className="flex items-center justify-between rounded-lg border px-3 py-1.5 text-sm">
                <span className="font-medium">{term.name}</span>
                <span className="text-muted-foreground tabular-nums">
                  {shortDate(term.startsOn)} – {shortDate(term.endsOn)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}
