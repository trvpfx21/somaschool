"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Filter,
  GraduationCap,
  Lightbulb,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  UserX,
} from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ReasoningCard } from "@/components/reasoning/reasoning-card";
import { runReasoningEngine } from "@/lib/domain/reasoning/reasoning-engine";
import { csvDownload } from "@/lib/domain/reporting";

export default function ReasoningPage() {
  const { state } = useApp();
  const [selectedDomain, setSelectedDomain] = useState<string>("all");
  const [severityFilter, setSeverityFilter] = useState<string>("all");

  const report = useMemo(() => {
    if (!state) return null;
    return runReasoningEngine(state);
  }, [state]);

  if (!state || !report) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        Loading Reasoning Engine context...
      </div>
    );
  }

  const { findings, summary, performanceAnalysis, progressionReport } = report;

  const filteredFindings = findings.filter((item) => {
    if (selectedDomain !== "all" && item.domain !== selectedDomain) return false;
    if (severityFilter !== "all" && item.severity !== severityFilter) return false;
    return true;
  });

  const handleExportCsv = () => {
    const rows = findings.map((item) => ({
      RuleId: item.ruleId,
      Severity: item.severity.toUpperCase(),
      Domain: item.domain,
      Title: item.title,
      Message: item.message,
      RuleName: item.ruleName ?? "",
      SourceRef: item.sourceRef ?? "",
    }));
    csvDownload(`somaschool-reasoning-report-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ugandan Education Reasoning Engine"
        description="Deterministic policy validation, academic performance analysis, curriculum compliance, and risk detection."
      >
        <Button variant="outline" size="sm" onClick={handleExportCsv} className="gap-2">
          <Download className="size-4" /> Export Report (CSV)
        </Button>
      </PageHeader>

      {/* Health Score and Operational Overview */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-border/80">
          <CardHeader className="p-4 pb-2">
            <CardDescription className="text-xs">School System Health</CardDescription>
            <CardTitle className="text-2xl font-bold flex items-center justify-between">
              <span>{summary.healthScore}%</span>
              {summary.healthScore >= 80 ? (
                <ShieldCheck className="size-6 text-emerald-500" />
              ) : summary.healthScore >= 60 ? (
                <AlertTriangle className="size-6 text-amber-500" />
              ) : (
                <AlertCircle className="size-6 text-red-500" />
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0 text-xs text-muted-foreground">
            Calculated from {report.rulesEvaluatedCount} national educational rules
          </CardContent>
        </Card>

        <Card className="border-border/80">
          <CardHeader className="p-4 pb-2">
            <CardDescription className="text-xs">Critical Policy Errors</CardDescription>
            <CardTitle className="text-2xl font-bold text-red-600 dark:text-red-400">
              {summary.errorsCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0 text-xs text-muted-foreground">
            Requires immediate administrative correction
          </CardContent>
        </Card>

        <Card className="border-border/80">
          <CardHeader className="p-4 pb-2">
            <CardDescription className="text-xs">Policy Warnings</CardDescription>
            <CardTitle className="text-2xl font-bold text-amber-600 dark:text-amber-400">
              {summary.warningsCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0 text-xs text-muted-foreground">
            Inconsistencies & missing assessment continuous data
          </CardContent>
        </Card>

        <Card className="border-border/80">
          <CardHeader className="p-4 pb-2">
            <CardDescription className="text-xs">Students Needing Support</CardDescription>
            <CardTitle className="text-2xl font-bold text-foreground">
              {performanceAnalysis.atRiskStudents.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0 text-xs text-muted-foreground">
            Academic intervention candidates identified
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="findings" className="space-y-4">
        <TabsList className="flex flex-wrap h-auto gap-1 p-1">
          <TabsTrigger value="findings" className="gap-2">
            <Lightbulb className="size-4" /> Rule Findings ({findings.length})
          </TabsTrigger>
          <TabsTrigger value="at-risk" className="gap-2">
            <UserX className="size-4" /> Academic Interventions ({performanceAnalysis.atRiskStudents.length})
          </TabsTrigger>
          <TabsTrigger value="progression" className="gap-2">
            <GraduationCap className="size-4" /> Progression & Exam Readiness ({progressionReport.evaluations.length})
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Findings List */}
        <TabsContent value="findings" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-card border rounded-lg">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                <Filter className="size-3.5" /> Domain:
              </span>
              {["all", "academic", "progression", "combination", "timetable", "attendance", "finance"].map((dom) => (
                <Button
                  key={dom}
                  variant={selectedDomain === dom ? "default" : "outline"}
                  size="xs"
                  onClick={() => setSelectedDomain(dom)}
                  className="capitalize text-xs h-7"
                >
                  {dom}
                </Button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground">Severity:</span>
              {["all", "error", "warning", "info"].map((sev) => (
                <Button
                  key={sev}
                  variant={severityFilter === sev ? "default" : "outline"}
                  size="xs"
                  onClick={() => setSeverityFilter(sev)}
                  className="capitalize text-xs h-7"
                >
                  {sev}
                </Button>
              ))}
            </div>
          </div>

          {filteredFindings.length === 0 ? (
            <Card className="p-8 text-center text-muted-foreground">
              <CheckCircle2 className="size-8 mx-auto text-emerald-500 mb-2" />
              <p className="font-semibold">No issues detected for selected filter</p>
              <p className="text-xs">All educational records adhere to configured policies and standards.</p>
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {filteredFindings.map((finding) => (
                <ReasoningCard key={finding.id} finding={finding} />
              ))}
            </div>
          )}
        </TabsContent>

        {/* Tab 2: At Risk Students */}
        <TabsContent value="at-risk" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-semibold">Students Recommended for Academic Support</CardTitle>
              <CardDescription className="text-xs">
                Students with overall average score under 40% or failing multiple core subjects based on approved term assessments.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {performanceAnalysis.atRiskStudents.length === 0 ? (
                <p className="text-sm text-center py-6 text-muted-foreground">No students currently flagged for academic intervention.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead>Risk Level</TableHead>
                      <TableHead>Overall %</TableHead>
                      <TableHead>Failed Subjects</TableHead>
                      <TableHead>Recommended Intervention</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {performanceAnalysis.atRiskStudents.map((item) => (
                      <TableRow key={item.studentId}>
                        <TableCell className="font-medium">
                          {item.studentName}
                          <span className="block text-xs font-mono text-muted-foreground">{item.admissionNumber}</span>
                        </TableCell>
                        <TableCell>{item.className}</TableCell>
                        <TableCell>
                          <Badge className={item.riskLevel === "high" ? "bg-red-500/15 text-red-600" : "bg-amber-500/15 text-amber-600"}>
                            {item.riskLevel.toUpperCase()}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-semibold">{item.overallPercentage ?? "—"}%</TableCell>
                        <TableCell>
                          {item.failingSubjects.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {item.failingSubjects.map((s) => (
                                <Badge key={s} variant="outline" className="text-xs text-red-600 border-red-200">
                                  {s}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground max-w-xs">
                          {item.suggestedInterventions.join("; ")}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 3: Progression & Exam Readiness */}
        <TabsContent value="progression" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-semibold">Student Progression & National Exam Readiness</CardTitle>
              <CardDescription className="text-xs">
                Evaluates student promotion readiness and identifies candidate eligibility for PLE (P.7), UCE (S.4), and UACE (S.6).
              </CardDescription>
            </CardHeader>
            <CardContent>
              {progressionReport.evaluations.length === 0 ? (
                <p className="text-sm text-center py-6 text-muted-foreground">No student enrollments available to evaluate.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Current Class</TableHead>
                      <TableHead>Overall Score</TableHead>
                      <TableHead>Passed Subjects</TableHead>
                      <TableHead>Reasoning Decision</TableHead>
                      <TableHead>Evaluation Summary</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {progressionReport.evaluations.map((item) => (
                      <TableRow key={item.studentId}>
                        <TableCell className="font-medium">
                          {item.studentName}
                          <span className="block text-xs font-mono text-muted-foreground">{item.admissionNumber}</span>
                        </TableCell>
                        <TableCell>{item.currentClassName}</TableCell>
                        <TableCell className="font-semibold">{item.overallPercent !== null ? `${item.overallPercent}%` : "—"}</TableCell>
                        <TableCell>{item.passedSubjectCount} / {item.totalSubjectsCount}</TableCell>
                        <TableCell>
                          <Badge
                            className={
                              item.decision === "national_exam_ready" || item.decision === "promote"
                                ? "bg-emerald-500/15 text-emerald-600 border-emerald-500/30"
                                : item.decision === "conditional_pass"
                                ? "bg-amber-500/15 text-amber-600 border-amber-500/30"
                                : "bg-red-500/15 text-red-600 border-red-500/30"
                            }
                          >
                            {item.decision.replace(/_/g, " ").toUpperCase()}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground max-w-sm">
                          {item.reasons.join(" ")}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
