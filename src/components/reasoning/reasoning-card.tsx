"use client";

import { useState } from "react";
import { AlertCircle, AlertTriangle, ChevronDown, ChevronUp, Info, ShieldAlert } from "lucide-react";
import type { ReasoningFindingItem } from "@/lib/domain/reasoning/reasoning-engine";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export function ReasoningCard({ finding }: { finding: ReasoningFindingItem }) {
  const [expanded, setExpanded] = useState(false);

  const getSeverityBadge = (severity: ReasoningFindingItem["severity"]) => {
    switch (severity) {
      case "error":
        return (
          <Badge className="bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30 gap-1">
            <AlertCircle className="size-3.5" /> Error
          </Badge>
        );
      case "warning":
        return (
          <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 gap-1">
            <AlertTriangle className="size-3.5" /> Warning
          </Badge>
        );
      case "info":
      default:
        return (
          <Badge className="bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30 gap-1">
            <Info className="size-3.5" /> Guidance
          </Badge>
        );
    }
  };

  const domainLabels: Record<ReasoningFindingItem["domain"], string> = {
    academic: "Academic Records",
    progression: "Progression & Promotion",
    combination: "Subject Combinations",
    timetable: "Timetable & Workload",
    attendance: "Attendance Safeguards",
    finance: "Financial Audit",
  };

  return (
    <Card className="border-border/80 shadow-xs hover:border-primary/40 transition-colors">
      <CardHeader className="p-4 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {getSeverityBadge(finding.severity)}
            <Badge variant="outline" className="text-xs">
              {domainLabels[finding.domain]}
            </Badge>
            {finding.ruleId && (
              <span className="text-xs font-mono text-muted-foreground">{finding.ruleId}</span>
            )}
          </div>
          {finding.sourceRef && (
            <span className="text-xs italic text-muted-foreground flex items-center gap-1">
              <ShieldAlert className="size-3 text-muted-foreground/70" />
              {finding.sourceRef}
            </span>
          )}
        </div>
        <CardTitle className="text-base font-semibold mt-2">{finding.title}</CardTitle>
      </CardHeader>
      <CardContent className="p-4 pt-0">
        <p className="text-sm text-foreground/90">{finding.message}</p>

        {Object.keys(finding.evidence).length > 0 && (
          <div className="mt-3">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground gap-1 hover:text-foreground"
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
              {expanded ? "Hide evidence trace" : "View evidence trace"}
            </Button>
            {expanded && (
              <pre className="mt-2 p-2.5 rounded bg-muted/60 text-xs font-mono overflow-x-auto text-muted-foreground border border-border/50">
                {JSON.stringify(finding.evidence, null, 2)}
              </pre>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
