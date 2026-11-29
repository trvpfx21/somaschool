"use client";

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  BookOpen,
  Download,
  Eye,
  FileText,
  Loader2,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import type { LibraryCategory, LibraryResource, LibraryStatus } from "@/lib/domain/types";
import { formatBytes, libraryCategoryLabel, libraryStatusLabel, LIBRARY_CATEGORIES } from "@/lib/domain/library";
import { canManageLibrary, canUploadLibraryResources } from "@/lib/domain/permissions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { FormSelect } from "@/components/shell/form-select";
import { EmptyState, PageHeader, StatCard } from "@/components/shell/page-header";
import { RoleGate } from "@/components/shell/role-gate";

const STATUS_TONE: Record<LibraryStatus, "default" | "secondary" | "outline" | "destructive"> = {
  published: "default",
  pending: "secondary",
  draft: "outline",
  unpublished: "outline",
};

export default function LibraryPage() {
  return (
    <RoleGate roles={["student", "teacher", "dos", "owner", "headteacher"]} title="The Digital Library is for staff and students">
      <LibraryScreen />
    </RoleGate>
  );
}

function LibraryScreen() {
  const { state, actor, loading, enqueue, refresh } = useApp();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<LibraryCategory | "">("");
  const [classId, setClassId] = useState<string>("");
  const [status, setStatus] = useState<string>("");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [preview, setPreview] = useState<LibraryResource | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const canUpload = canUploadLibraryResources(actor.role);
  const canReview = canManageLibrary(actor.role);

  const resources = useMemo(() => {
    if (!state) return [];
    const query = search.trim().toLowerCase();
    return [...state.libraryResources]
      .filter((item) => {
        if (category && item.category !== category) return false;
        if (classId && !item.classIds.includes(classId)) return false;
        if (status && item.status !== status) return false;
        if (!query) return true;
        return [item.title, item.description, item.topic ?? "", item.fileName]
          .join(" ")
          .toLowerCase()
          .includes(query);
      })
      .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  }, [state, search, category, classId, status]);

  if (loading || !state) return <Skeleton className="h-64" />;

  const pending = state.libraryResources.filter((item) => item.status === "pending").length;
  const classOptions = state.classes.map((item) => ({ value: item.id, label: item.name }));

  const setStatusFor = async (resource: LibraryResource, next: LibraryStatus) => {
    setBusyId(resource.id);
    try {
      await enqueue({
        type: "library.status",
        payload: { resourceId: resource.id, status: next },
        requiresOnline: true,
      });
      toast.success(
        next === "published"
          ? `"${resource.title}" is published to students.`
          : `"${resource.title}" is now ${libraryStatusLabel(next).toLowerCase()}.`,
      );
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (resource: LibraryResource) => {
    setBusyId(resource.id);
    try {
      const response = await fetch("/api/library", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ resourceId: resource.id }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        toast.error(data.error ?? "Could not remove the document.");
        return;
      }
      toast.success("Document removed from the library.");
      await refresh();
    } catch {
      toast.error("Could not reach the server.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Digital library"
        description={
          canReview
            ? "Review, publish and remove learning materials for the school"
            : canUpload
              ? "Upload notes, past papers and revision material for your classes"
              : "Notes, past papers and revision material published for your class"
        }
      >
        {canUpload ? (
          <Button size="sm" onClick={() => setUploadOpen(true)}>
            <Upload /> Upload document
          </Button>
        ) : null}
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label={actor.role === "student" ? "Available to you" : "Published"}
          value={state.libraryResources.filter((item) => item.status === "published").length}
          hint="Documents students can open"
        />
        <StatCard
          label="Awaiting review"
          value={pending}
          tone={pending ? "warning" : "neutral"}
          hint={canReview ? "Approve to publish" : "Waiting for the Director of Studies"}
        />
        <StatCard
          label="Your uploads"
          value={state.libraryResources.filter((item) => item.uploadedByUserId === actor.userId).length}
          hint="Documents you added"
        />
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Search the library</CardTitle>
          <CardDescription>Filter by category, class and status</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Title, topic or file name"
              className="pl-9"
              aria-label="Search documents"
            />
          </div>
          <FormSelect
            value={category}
            onValueChange={(next) => setCategory(next)}
            options={LIBRARY_CATEGORIES.map((item) => ({ value: item.value, label: item.label }))}
            placeholder="All categories"
            aria-label="Filter by category"
          />
          <FormSelect
            value={classId}
            onValueChange={(next) => setClassId(next)}
            options={classOptions}
            placeholder="All classes"
            aria-label="Filter by class"
          />
          {canUpload ? (
            <FormSelect
              value={status}
              onValueChange={(next) => setStatus(next)}
              options={[
                { value: "published", label: "Published" },
                { value: "pending", label: "Awaiting review" },
                { value: "draft", label: "Draft" },
                { value: "unpublished", label: "Unpublished" },
              ]}
              placeholder="Any status"
              aria-label="Filter by status"
            />
          ) : null}
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>{resources.length} document(s)</CardTitle>
          <CardDescription>
            {canReview
              ? "Nothing is visible to students until it is published."
              : "Only documents published for your class are listed."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {resources.length === 0 ? (
            <EmptyState
              title="No documents match"
              hint={canUpload ? "Upload a PDF or image to get started." : "Your teachers have not published material here yet."}
            />
          ) : (
            <>
              {/* Phones get cards; the table is for wider screens. */}
              <ul className="grid gap-3 md:hidden">
                {resources.map((item) => (
                  <li key={item.id} className="rounded-xl border p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{item.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {libraryCategoryLabel(item.category)} · {formatBytes(item.byteSize)}
                        </p>
                      </div>
                      <Badge variant={STATUS_TONE[item.status]}>{libraryStatusLabel(item.status)}</Badge>
                    </div>
                    {item.description ? <p className="mt-1.5 line-clamp-2 text-sm text-muted-foreground">{item.description}</p> : null}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {item.classIds
                        .map((id) => state.classes.find((entry) => entry.id === id)?.name ?? "")
                        .filter(Boolean)
                        .join(", ") || "Whole school"}
                      {item.subjectId ? ` · ${state.subjects.find((entry) => entry.id === item.subjectId)?.name ?? ""}` : ""}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => setPreview(item)}>
                        <Eye /> Preview
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => window.open(`/api/library/${item.id}?download=1`, "_blank")}>
                        <Download /> Download
                      </Button>
                      {canReview ? (
                        item.status === "published" ? (
                          <Button size="sm" variant="outline" disabled={busyId === item.id} onClick={() => void setStatusFor(item, "unpublished")}>
                            Unpublish
                          </Button>
                        ) : (
                          <Button size="sm" disabled={busyId === item.id} onClick={() => void setStatusFor(item, "published")}>
                            <ShieldCheck /> Publish
                          </Button>
                        )
                      ) : null}
                      {canReview || item.uploadedByUserId === actor.userId ? (
                        <Button size="sm" variant="ghost" disabled={busyId === item.id} onClick={() => void remove(item)}>
                          <Trash2 /> Remove
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>

              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Document</TableHead>
                      <TableHead>Class / subject</TableHead>
                      <TableHead>Uploaded</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {resources.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="max-w-72">
                          <div className="flex items-start gap-2">
                            <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                            <div className="min-w-0">
                              <p className="truncate font-medium">{item.title}</p>
                              <p className="truncate text-xs text-muted-foreground">
                                {libraryCategoryLabel(item.category)} · {formatBytes(item.byteSize)}
                                {item.topic ? ` · ${item.topic}` : ""}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {item.classIds
                            .map((id) => state.classes.find((entry) => entry.id === id)?.name ?? "")
                            .filter(Boolean)
                            .join(", ") || "Whole school"}
                          {item.subjectId ? (
                            <span className="block text-xs">
                              {state.subjects.find((entry) => entry.id === item.subjectId)?.name ?? ""}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {new Date(item.uploadedAt).toLocaleDateString("en-GB")}
                          <span className="block text-xs">
                            {state.users.find((entry) => entry.id === item.uploadedByUserId)?.fullName ?? "Staff"}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge variant={STATUS_TONE[item.status]}>{libraryStatusLabel(item.status)}</Badge>
                          {item.downloadCount > 0 ? (
                            <span className="mt-1 block text-xs text-muted-foreground">{item.downloadCount} download(s)</span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button size="sm" variant="outline" onClick={() => setPreview(item)} aria-label="Preview document">
                              <Eye />
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => window.open(`/api/library/${item.id}?download=1`, "_blank")} aria-label="Download document">
                              <Download />
                            </Button>
                            {canReview ? (
                              item.status === "published" ? (
                                <Button size="sm" variant="outline" disabled={busyId === item.id} onClick={() => void setStatusFor(item, "unpublished")}>
                                  Unpublish
                                </Button>
                              ) : (
                                <Button size="sm" disabled={busyId === item.id} onClick={() => void setStatusFor(item, "published")}>
                                  <ShieldCheck /> Publish
                                </Button>
                              )
                            ) : null}
                            {canReview || item.uploadedByUserId === actor.userId ? (
                              <Button size="sm" variant="ghost" disabled={busyId === item.id} onClick={() => void remove(item)} aria-label="Remove document">
                                <Trash2 />
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {canUpload ? <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} onUploaded={() => void refresh()} /> : null}
      <PreviewDialog resource={preview} onOpenChange={(open) => !open && setPreview(null)} />
    </div>
  );
}

function UploadDialog({
  open,
  onOpenChange,
  onUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUploaded: () => void;
}) {
  const { state, actor, branchFilter } = useApp();
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<LibraryCategory>("notes");
  const [subjectId, setSubjectId] = useState("");
  const [topic, setTopic] = useState("");
  const [academicYearId, setAcademicYearId] = useState("");
  const [termId, setTermId] = useState("");
  const [classIds, setClassIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  if (!state) return null;

  const myAssignments = state.assignments.filter((item) => item.teacherUserId === actor.userId);
  const classOptions = (actor.role === "teacher"
    ? state.classes.filter((item) => myAssignments.some((assignment) => assignment.classId === item.id))
    : state.classes
  ).map((item) => ({ id: item.id, name: item.name }));
  const subjectOptions = (actor.role === "teacher"
    ? state.subjects.filter((item) => myAssignments.some((assignment) => assignment.subjectId === item.id))
    : state.subjects
  ).map((item) => ({ value: item.id, label: item.name }));
  const yearOptions = [...state.academicYears]
    .sort((a, b) => b.startsOn.localeCompare(a.startsOn))
    .map((item) => ({ value: item.id, label: item.name }));
  const termOptions = state.terms
    .filter((item) => !academicYearId || item.academicYearId === academicYearId)
    .map((item) => ({ value: item.id, label: item.name }));

  const toggleClass = (id: string) => {
    setClassIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  };

  const submit = async () => {
    if (!file) {
      toast.error("Choose a PDF or image document first.");
      return;
    }
    if (!title.trim()) {
      toast.error("Give the document a title.");
      return;
    }
    if (classIds.length === 0) {
      toast.error("Choose at least one class.");
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("title", title);
      form.append("description", description);
      form.append("category", category);
      form.append("subjectId", subjectId);
      form.append("topic", topic);
      form.append("academicYearId", academicYearId);
      form.append("termId", termId);
      if (branchFilter) form.append("branchId", branchFilter);
      for (const id of classIds) form.append("classIds", id);
      const response = await fetch("/api/library", { method: "POST", body: form });
      const data = (await response.json()) as { error?: string; notice?: string };
      if (!response.ok) {
        toast.error(data.error ?? "The upload failed.");
        return;
      }
      toast.success(data.notice ?? "Uploaded.");
      setFile(null);
      setTitle("");
      setDescription("");
      setTopic("");
      setClassIds([]);
      if (fileInput.current) fileInput.current.value = "";
      onUploaded();
      onOpenChange(false);
    } catch {
      toast.error("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Upload a learning document</DialogTitle>
          <DialogDescription>
            PDF, JPEG or PNG. {actor.role === "teacher" ? "Your upload is reviewed by the Director of Studies before students see it." : "Your upload is published immediately."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[65vh] gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="lib-title">Title</Label>
            <Input id="lib-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="P.6 Mathematics revision notes" />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="lib-desc">Description</Label>
            <Textarea
              id="lib-desc"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={2}
              placeholder="What does this document cover?"
            />
          </div>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Category</span>
            <FormSelect
              value={category}
              onValueChange={(next) => setCategory(next as LibraryCategory)}
              options={LIBRARY_CATEGORIES.map((item) => ({ value: item.value, label: item.label }))}
            />
          </div>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Subject</span>
            <FormSelect value={subjectId} onValueChange={setSubjectId} options={subjectOptions} placeholder="Optional" />
          </div>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Academic year</span>
            <FormSelect
              value={academicYearId}
              onValueChange={(next) => {
                setAcademicYearId(next);
                setTermId("");
              }}
              options={yearOptions}
              placeholder="Optional"
            />
          </div>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Term</span>
            <FormSelect value={termId} onValueChange={setTermId} options={termOptions} placeholder="Optional" />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="lib-topic">Topic</Label>
            <Input id="lib-topic" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="Fractions and decimals" />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <span className="text-sm font-medium">Classes that may open it</span>
            <div className="grid max-h-40 gap-1.5 overflow-y-auto rounded-lg border p-2.5 sm:grid-cols-2">
              {classOptions.length === 0 ? (
                <p className="text-sm text-muted-foreground">No classes available to you yet.</p>
              ) : (
                classOptions.map((item) => (
                  <label key={item.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={classIds.includes(item.id)} onCheckedChange={() => toggleClass(item.id)} />
                    {item.name}
                  </label>
                ))
              )}
            </div>
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="lib-file">Document file</Label>
            <Input
              id="lib-file"
              ref={fileInput}
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
            <p className="text-xs text-muted-foreground">
              Stored privately on the school server and only served to students in the classes you pick.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />} Upload
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PreviewDialog({
  resource,
  onOpenChange,
}: {
  resource: LibraryResource | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={Boolean(resource)} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BookOpen className="size-4" /> {resource?.title ?? "Preview"}
          </DialogTitle>
          <DialogDescription>
            {resource ? `${libraryCategoryLabel(resource.category)} · ${formatBytes(resource.byteSize)}` : ""}
          </DialogDescription>
        </DialogHeader>
        {resource ? (
          <div className="overflow-hidden rounded-lg border bg-muted">
            {resource.contentType === "application/pdf" ? (
              <iframe
                src={`/api/library/${resource.id}`}
                title={resource.title}
                className="h-[65vh] w-full bg-white"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/library/${resource.id}`} alt={resource.title} className="max-h-[65vh] w-full object-contain" />
            )}
          </div>
        ) : null}
        <DialogFooter>
          {resource ? (
            <Button variant="outline" onClick={() => window.open(`/api/library/${resource.id}?download=1`, "_blank")}>
              <Download /> Download
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
