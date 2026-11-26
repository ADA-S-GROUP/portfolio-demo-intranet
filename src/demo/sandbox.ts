import "server-only";
import { PGlite, types } from "@electric-sql/pglite";
import { cookies } from "next/headers";
import { seed } from "./seed";

/**
 * Démo : bac à sable. Une base PostgreSQL embarquée (PGlite, en mémoire) par visiteur, copiée d'une base modèle
 * remplie de données fictives. Les modifications faites pendant une visite restent visibles le temps de la visite,
 * ne sont vues par personne d'autre et disparaissent ensuite (inactivité, redémarrage du serveur ou bouton
 * « Réinitialiser la démo »). Rien n'est jamais écrit sur disque.
 */

export const SANDBOX_COOKIE = "demo_sandbox";
const MAX_SANDBOXES = 4;
const IDLE_MS = 45 * 60_000;

type Entry = { db: Promise<PGlite>; lastUsed: number };
type State = { template?: Promise<File | Blob>; sandboxes: Map<string, Entry> };
const g = globalThis as unknown as { __demoSandbox?: State };
const state: State = (g.__demoSandbox ??= { sandboxes: new Map() });

/** Comme le pilote de production : bigint et numeric en texte (l'application les convertit elle-même). */
const parsers = { [types.INT8]: (v: string) => v, [types.NUMERIC]: (v: string) => v };

async function open(loadDataDir?: File | Blob): Promise<PGlite> {
  const pg = await PGlite.create({ loadDataDir, parsers });
  await pg.exec("SET TIME ZONE 'UTC'");
  return pg;
}

/** Base modèle : créée et remplie une fois par processus, puis copiée pour chaque visiteur. */
function template(): Promise<File | Blob> {
  state.template ??= (async () => {
    const t0 = Date.now();
    const pg = await open();
    await seed(pg);
    const dump = await pg.dumpDataDir("none");
    await pg.close();
    console.log(`[démo] base modèle prête en ${Date.now() - t0} ms`);
    return dump;
  })().catch((e) => {
    state.template = undefined;
    throw e;
  });
  return state.template;
}

function evict() {
  const now = Date.now();
  for (const [id, e] of state.sandboxes) {
    if (now - e.lastUsed > IDLE_MS) close(id);
  }
  while (state.sandboxes.size > MAX_SANDBOXES) {
    const oldest = [...state.sandboxes.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed)[0];
    close(oldest[0]);
  }
}

function close(id: string) {
  const e = state.sandboxes.get(id);
  state.sandboxes.delete(id);
  e?.db.then((pg) => pg.close()).catch(() => {});
}

export function sandboxFor(id: string): Promise<PGlite> {
  let e = state.sandboxes.get(id);
  if (!e) {
    e = { db: template().then((t) => open(t)), lastUsed: Date.now() };
    e.db.catch(() => state.sandboxes.delete(id));
    state.sandboxes.set(id, e);
    evict();
  }
  e.lastUsed = Date.now();
  return e.db;
}

/** Bac à sable du visiteur (cookie posé par src/proxy.ts) ; un bac commun hors requête. */
export async function currentSandbox(): Promise<PGlite> {
  let id: string | undefined;
  try {
    id = (await cookies()).get(SANDBOX_COOKIE)?.value;
  } catch {
    // hors du contexte d'une requête (démarrage, scripts)
  }
  return sandboxFor(id && /^[a-zA-Z0-9_-]{8,64}$/.test(id) ? id : "commun");
}

/** Remet le bac à sable du visiteur dans l'état d'origine. */
export async function resetCurrentSandbox() {
  const id = (await cookies()).get(SANDBOX_COOKIE)?.value;
  if (id) close(id);
}
