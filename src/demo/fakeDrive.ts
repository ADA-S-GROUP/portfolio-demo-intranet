import "server-only";
import { createHash } from "node:crypto";
import { currentSandbox } from "./sandbox";

/**
 * Démo : imitation des quelques appels de l'API Google Drive v3 utilisés par la documentation, servie par la table
 * demo_drive_files du bac à sable du visiteur. Les pages se lisent, se modifient, se renomment, se déplacent et se
 * créent comme avec le vrai Drive ; rien ne sort du serveur.
 */

type Row = {
  id: string;
  name: string;
  mime_type: string;
  parent: string | null;
  content: string | null;
  created_time: string;
  modified_time: string;
  modified_by: string | null;
  app_properties: Record<string, string> | string;
};

const iso = (v: string) => new Date(v).toISOString();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function file(r: Row) {
  const props = typeof r.app_properties === "string" ? JSON.parse(r.app_properties) : r.app_properties;
  return {
    id: r.id,
    name: r.name,
    mimeType: r.mime_type,
    createdTime: iso(r.created_time),
    modifiedTime: iso(r.modified_time),
    size: r.content != null ? String(Buffer.byteLength(r.content, "utf8")) : undefined,
    webViewLink: null,
    md5Checksum: r.content != null ? createHash("md5").update(r.content).digest("hex") : undefined,
    appProperties: props,
    parents: r.parent ? [r.parent] : [],
    lastModifyingUser: r.modified_by ? { displayName: r.modified_by } : undefined,
  };
}

/** Lit un corps multipart/related (métadonnées JSON + contenu). */
function parseMultipart(body: string, contentType: string): { meta: Record<string, unknown>; content: string } {
  const boundary = /boundary=([^;]+)/.exec(contentType)?.[1] ?? "";
  const parts = body.split(`--${boundary}`).slice(1, -1).map((p) => p.replace(/^\r\n/, "").replace(/\r\n$/, ""));
  const strip = (p: string) => p.slice(p.indexOf("\r\n\r\n") + 4);
  return { meta: JSON.parse(strip(parts[0] ?? "{}") || "{}"), content: strip(parts[1] ?? "") };
}

export async function fakeDrive(
  path: string,
  params: Record<string, string>,
  init: { method?: string; body?: string; headers?: Record<string, string>; upload?: boolean },
): Promise<Response> {
  const pg = await currentSandbox();
  const method = init.method ?? "GET";
  const one = async (id: string) => (await pg.query<Row>("SELECT * FROM demo_drive_files WHERE id = $1", [id])).rows[0];
  const m = /^files(?:\/([^/]+))?(\/export)?$/.exec(path);
  if (!m) return json({ error: { message: "Appel non pris en charge par la démo." } }, 400);
  const [, id, exp] = m;

  if (method === "GET" && !id) {
    const parent = /'([^']+)' in parents/.exec(params.q ?? "")?.[1];
    const rows = (await pg.query<Row>("SELECT * FROM demo_drive_files WHERE parent = $1 ORDER BY name", [parent])).rows;
    return json({ files: rows.map(file) });
  }
  if (method === "GET" && id) {
    const r = await one(id);
    if (!r) return json({ error: { message: "Fichier introuvable." } }, 404);
    if (exp || params.alt === "media") return new Response(r.content ?? "", { headers: { "content-type": r.mime_type } });
    return json(file(r));
  }

  if (params.uploadType === "resumable") {
    return json({ error: { message: "Le téléversement de médias est désactivé dans la démo." } }, 400);
  }

  const editor = (meta: Record<string, unknown>) => (meta.appProperties as Record<string, string> | undefined)?.portalEditor ?? "Démo";
  if (method === "PATCH" && id) {
    const r = await one(id);
    if (!r) return json({ error: { message: "Fichier introuvable." } }, 404);
    let meta: Record<string, unknown>;
    let content = r.content;
    if (params.uploadType === "multipart") ({ meta, content } = parseMultipart(init.body ?? "", init.headers?.["Content-Type"] ?? ""));
    else meta = JSON.parse(init.body ?? "{}");
    const parent = params.addParents ?? r.parent;
    await pg.query(
      `UPDATE demo_drive_files SET name = $2, parent = $3, content = $4, modified_time = now(), modified_by = $5,
         app_properties = app_properties || $6::jsonb WHERE id = $1`,
      [id, (meta.name as string) ?? r.name, parent, content, editor(meta), JSON.stringify(meta.appProperties ?? {})],
    );
    return json(file(await one(id)));
  }
  if (method === "POST" && !id && params.uploadType === "multipart") {
    const { meta, content } = parseMultipart(init.body ?? "", init.headers?.["Content-Type"] ?? "");
    const newId = `d-${crypto.randomUUID().slice(0, 8)}`;
    await pg.query(
      `INSERT INTO demo_drive_files (id, name, mime_type, parent, content, modified_by, app_properties) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [newId, meta.name, meta.mimeType ?? "text/markdown", (meta.parents as string[])[0], content, editor(meta), JSON.stringify(meta.appProperties ?? {})],
    );
    return json(file(await one(newId)));
  }
  return json({ error: { message: "Appel non pris en charge par la démo." } }, 400);
}
