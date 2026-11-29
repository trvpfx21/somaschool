import { NextResponse } from "next/server";
import { applyMutation } from "@/lib/domain/engine";
import { createId } from "@/lib/domain/ids";
import { libraryConfigOf } from "@/lib/domain/library";
import { canUploadLibraryResources } from "@/lib/domain/permissions";
import type { MutationRecord } from "@/lib/domain/types";
import { withStore } from "@/lib/server/file-store";
import { deleteLibraryFile, extensionForContentType, saveLibraryFile, sniffContentType } from "@/lib/server/library-files";
import { publicState } from "@/lib/server/public-state";
import { getActor } from "@/lib/server/session";

// The store and the library files both live on disk.
export const runtime = "nodejs";

/** Reads either repeated form fields or one JSON array from the form. */
function readClassIds(form: FormData): string[] {
  const repeated = form.getAll("classIds").map((item) => String(item)).filter(Boolean);
  if (repeated.length) return repeated;
  const single = String(form.get("classIdsJson") ?? "").trim();
  if (!single) return [];
  try {
    const parsed = JSON.parse(single);
    return Array.isArray(parsed) ? parsed.map((item) => String(item)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export async function POST(request: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (!canUploadLibraryResources(actor.role)) {
    return NextResponse.json({ error: "You cannot upload learning resources." }, { status: 403 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "The upload could not be read. Try again." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Choose a PDF or image document to upload." }, { status: 400 });
  }

  const state = await withStore((store) => store.schools[actor.schoolId]);
  if (!state) return NextResponse.json({ error: "School not found." }, { status: 404 });
  const config = libraryConfigOf(state.school);
  if (file.size > config.maxFileBytes) {
    return NextResponse.json(
      { error: `Files must be ${Math.round(config.maxFileBytes / (1024 * 1024))} MB or smaller.` },
      { status: 413 },
    );
  }
  if (!config.allowedContentTypes.includes(file.type)) {
    return NextResponse.json({ error: "Only PDF, JPEG or PNG documents can be uploaded." }, { status: 415 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  // The browser's content type is a claim; the first bytes are evidence.
  const sniffed = sniffContentType(bytes);
  if (!sniffed || sniffed !== file.type) {
    return NextResponse.json(
      { error: "That file's contents do not match a PDF, JPEG or PNG document." },
      { status: 415 },
    );
  }

  const resourceId = createId("lib");
  // Random, unguessable key: the stored name says nothing about the student,
  // class or title, and the directory is never served statically.
  const storageKey = `${resourceId.replace(/[^a-z0-9_-]/gi, "")}.${extensionForContentType(sniffed)}`;

  const applied = await withStore((store) => {
    const current = store.schools[actor.schoolId];
    if (!current) return { ok: false as const, message: "School not found." };
    const mutation: MutationRecord = {
      id: createId("mut"),
      schoolId: actor.schoolId,
      actorUserId: actor.userId,
      type: "library.create",
      payload: {
        id: resourceId,
        title: form.get("title"),
        description: form.get("description") || undefined,
        category: form.get("category"),
        classIds: readClassIds(form),
        levelId: form.get("levelId") || undefined,
        subjectId: form.get("subjectId") || undefined,
        topic: form.get("topic") || undefined,
        academicYearId: form.get("academicYearId") || undefined,
        termId: form.get("termId") || undefined,
        branchId: form.get("branchId") || undefined,
        status: form.get("status") || undefined,
        fileName: file.name,
        contentType: sniffed,
        byteSize: bytes.length,
        storageKey,
      },
      createdAt: new Date().toISOString(),
      status: "syncing",
      requiresOnline: true,
    };
    const result = applyMutation(current, actor, mutation);
    if (!result.ok) return { ok: false as const, message: result.message };
    store.schools[actor.schoolId] = result.state;
    return { ok: true as const, state: result.state };
  });

  if (!applied.ok) {
    return NextResponse.json({ error: applied.message }, { status: 400 });
  }

  try {
    await saveLibraryFile(actor.schoolId, storageKey, bytes);
  } catch {
    // The metadata must not outlive a file that was never written.
    await withStore((store) => {
      const current = store.schools[actor.schoolId];
      if (!current) return;
      store.schools[actor.schoolId] = {
        ...current,
        libraryResources: current.libraryResources.filter((item) => item.id !== resourceId),
      };
    });
    return NextResponse.json({ error: "The document could not be stored. Please try again." }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    resourceId,
    state: publicState(applied.state, actor),
    notice:
      applied.state.libraryResources.find((item) => item.id === resourceId)?.status === "pending"
        ? "Uploaded. The Director of Studies must publish it before students can open it."
        : "Uploaded to the Digital Library.",
  });
}

export async function DELETE(request: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const resourceId = String((body as { resourceId?: string }).resourceId ?? "");
  if (!resourceId) return NextResponse.json({ error: "Choose a resource to remove." }, { status: 400 });

  const outcome = await withStore((store) => {
    const current = store.schools[actor.schoolId];
    if (!current) return { ok: false as const, message: "School not found." };
    const resource = current.libraryResources.find((item) => item.id === resourceId);
    if (!resource) return { ok: false as const, message: "Resource not found." };
    const mutation: MutationRecord = {
      id: createId("mut"),
      schoolId: actor.schoolId,
      actorUserId: actor.userId,
      type: "library.remove",
      payload: { resourceId },
      createdAt: new Date().toISOString(),
      status: "syncing",
      requiresOnline: true,
    };
    const result = applyMutation(current, actor, mutation);
    if (!result.ok) return { ok: false as const, message: result.message };
    store.schools[actor.schoolId] = result.state;
    return { ok: true as const, state: result.state, storageKey: resource.storageKey };
  });

  if (!outcome.ok) return NextResponse.json({ error: outcome.message }, { status: 400 });
  await deleteLibraryFile(actor.schoolId, outcome.storageKey);
  return NextResponse.json({ ok: true, state: publicState(outcome.state, actor) });
}
