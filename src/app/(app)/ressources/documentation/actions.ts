"use server";

import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireView, requireViewEdit } from "@/lib/auth/views";
import type { CurrentUser } from "@/lib/auth/session";
import { DriveError, clearDocsCache } from "@/lib/docs/drive";
import {
  EditError,
  applyChange,
  applyMapImport,
  createPage,
  planChange,
  saveDoc,
  startMediaUpload,
  type ApplyResult,
  type Plan,
  type PlanRequest,
  type SaveInput,
  type SaveResult,
  type TemplateKey,
} from "@/lib/docs/edit";

const VIEW = "/ressources/documentation";

/** « Rafraîchir » : relit l'arborescence du dossier Drive (sinon gardée 5 minutes). */
export async function refreshDocs() {
  await requireView(VIEW);
  clearDocsCache();
  revalidatePath(VIEW, "layout");
}

/* ── Édition (droit « Peut modifier » de la vue, Administration › Accès aux vues) ── */

type Fail = { ok: false; error: string };

/** Nom noté dans le fichier Drive (`appProperties`, 124 octets au plus avec la clé). */
const editorOf = (u: CurrentUser) => (u.name?.trim() || u.email).slice(0, 80);

/** Les erreurs attendues (Drive, règles) remontent en clair ; les autres restent génériques. */
function fail(e: unknown): Fail {
  unstable_rethrow(e); // redirection (session expirée, vue fermée) : laissée à Next.
  if (e instanceof EditError || e instanceof DriveError) return { ok: false, error: e.message };
  console.error("[documentation]", e);
  return { ok: false, error: e instanceof Error && e.message.startsWith("Modification réservée") ? e.message : "Erreur inattendue : rien n'a été modifié." };
}

export async function saveDocAction(input: SaveInput): Promise<SaveResult> {
  try {
    const user = await requireViewEdit(VIEW);
    if (typeof input?.id !== "string" || typeof input.text !== "string" || input.text.length > 2_000_000) return { ok: false, error: "Texte invalide." };
    const res = await saveDoc(
      { id: input.id, baseMd5: input.baseMd5 ?? null, mode: input.mode === "full" ? "full" : "body", text: input.text, props: input.props },
      editorOf(user),
    );
    if (res.ok) revalidatePath(VIEW, "layout");
    return res;
  } catch (e) {
    return fail(e);
  }
}

function cleanRequest(r: PlanRequest): PlanRequest {
  if (r?.action === "rename" && typeof r.id === "string" && typeof r.title === "string") return { action: "rename", id: r.id, title: r.title.slice(0, 300) };
  if (r?.action === "move" && typeof r.id === "string" && typeof r.folderId === "string") {
    return { action: "move", id: r.id, folderId: r.folderId, afterId: typeof r.afterId === "string" ? r.afterId : null };
  }
  throw new EditError("Demande invalide.");
}

/** Aperçu d'un renommage ou d'un déplacement : fichiers touchés et pages dont les liens suivent. */
export async function planDocChange(r: PlanRequest): Promise<{ ok: true; plan: Plan } | Fail> {
  try {
    await requireViewEdit(VIEW);
    return { ok: true, plan: await planChange(cleanRequest(r)) };
  } catch (e) {
    return fail(e);
  }
}

export async function applyDocChange(r: PlanRequest): Promise<{ ok: true; result: ApplyResult } | Fail> {
  try {
    const user = await requireViewEdit(VIEW);
    const result = await applyChange(cleanRequest(r), editorOf(user));
    revalidatePath(VIEW, "layout");
    return { ok: true, result };
  } catch (e) {
    clearDocsCache();
    revalidatePath(VIEW, "layout");
    return fail(e);
  }
}

export async function createDocPage(input: { template: TemplateKey; title: string; folderId: string; afterId: string | null }): Promise<
  { ok: true; id: string; result: ApplyResult | null } | Fail
> {
  try {
    const user = await requireViewEdit(VIEW);
    if (input?.template !== "procedure" && input?.template !== "reference") throw new EditError("Choisissez un modèle.");
    if (typeof input.title !== "string" || typeof input.folderId !== "string") throw new EditError("Demande invalide.");
    const { id, result } = await createPage(
      { template: input.template, title: input.title.slice(0, 300), folderId: input.folderId, afterId: typeof input.afterId === "string" ? input.afterId : null },
      editorOf(user),
    );
    revalidatePath(VIEW, "layout");
    return { ok: true, id, result };
  } catch (e) {
    return fail(e);
  }
}

/** Téléversement d'un média : session Drive ouverte ici, fichier envoyé par le navigateur directement à Google. */
export async function startDocUpload(file: { name: string; type: string; size: number }): Promise<{ ok: true; url: string; name: string } | Fail> {
  try {
    const user = await requireViewEdit(VIEW);
    if (typeof file?.name !== "string" || typeof file.type !== "string" || typeof file.size !== "number") throw new EditError("Fichier invalide.");
    const h = await headers();
    const origin = h.get("origin") ?? `https://${h.get("host")}`;
    const res = await startMediaUpload({ name: file.name.slice(0, 200), type: file.type, size: file.size }, origin, editorOf(user));
    return { ok: true, ...res };
  } catch (e) {
    return fail(e);
  }
}

/** Fin du téléversement : la liste des médias est relue. */
export async function finishDocUpload(): Promise<void> {
  await requireViewEdit(VIEW);
  clearDocsCache();
  revalidatePath(VIEW, "layout");
}

/** Report de l'ancien tableau de la cartographie dans les propriétés des pages (rien n'est écrasé). */
export async function importProcessMap(): Promise<{ ok: true; pages: number; failed: string[] } | Fail> {
  try {
    const user = await requireViewEdit(VIEW);
    const res = await applyMapImport(editorOf(user));
    revalidatePath(VIEW, "layout");
    return { ok: true, ...res };
  } catch (e) {
    return fail(e);
  }
}
