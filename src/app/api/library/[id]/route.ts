import { NextResponse } from "next/server";
import { libraryForStaff, resourceVisibleToStudent } from "@/lib/domain/library";
import { canManageLibrary } from "@/lib/domain/permissions";
import { withStore } from "@/lib/server/file-store";
import { readLibraryFile } from "@/lib/server/library-files";
import { getActor } from "@/lib/server/session";

export const runtime = "nodejs";

/**
 * The only way to read a library document. Every request re-checks the session,
 * the school, the class scope and the approval status before a single byte is
 * returned, so a copied link is useless in another account or after the
 * Director of Studies unpublishes the resource.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id } = await params;
  const url = new URL(request.url);
  const wantsDownload = url.searchParams.get("download") === "1";

  const found = await withStore((store) => {
    const state = store.schools[actor.schoolId];
    if (!state) return { error: "School not found." as const, status: 404 };
    const resource = state.libraryResources.find((item) => item.id === id && item.schoolId === actor.schoolId);
    if (!resource) return { error: "Document not found." as const, status: 404 };

    // A member limited to one campus never receives another campus's document,
    // even when their broader role would otherwise allow it.
    if (actor.branchIds?.length && resource.branchId && !actor.branchIds.includes(resource.branchId)) {
      return { error: "Document not found." as const, status: 404 };
    }

    let allowed = false;
    if (actor.role === "student") {
      const student = state.students.find((item) => item.userId === actor.userId);
      allowed = Boolean(student && resourceVisibleToStudent(state, student, resource));
    } else if (actor.role === "teacher") {
      allowed = libraryForStaff(state, actor).some((item) => item.id === resource.id);
    } else if (canManageLibrary(actor.role)) {
      allowed = true;
    } else {
      allowed = resource.status === "published";
    }
    if (!allowed) {
      return { error: "You do not have access to this document." as const, status: 403 };
    }
    return { state, resource };
  });

  if ("error" in found) return NextResponse.json({ error: found.error }, { status: found.status });

  const bytes = await readLibraryFile(actor.schoolId, found.resource.storageKey);
  if (!bytes) {
    return NextResponse.json(
      { error: "The document file is unavailable. Ask the school office to upload it again." },
      { status: 404 },
    );
  }

  if (wantsDownload) {
    // Counted only for real downloads, not for every preview render.
    await withStore((store) => {
      const state = store.schools[actor.schoolId];
      if (!state) return;
      store.schools[actor.schoolId] = {
        ...state,
        libraryResources: state.libraryResources.map((item) =>
          item.id === found.resource.id ? { ...item, downloadCount: item.downloadCount + 1 } : item,
        ),
      };
    });
  }

  const safeName = found.resource.fileName.replace(/["\r\n]/g, "").slice(0, 120) || "document";
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": found.resource.contentType,
      "content-length": String(bytes.length),
      // inline for preview, attachment for download; either way the response is
      // private to this session and must never be cached by a shared proxy.
      "content-disposition": `${wantsDownload ? "attachment" : "inline"}; filename="${safeName}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
