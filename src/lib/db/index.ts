import "server-only";
import { drizzle } from "drizzle-orm/pglite";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { currentSandbox } from "@/demo/sandbox";
import * as schema from "./schema";

/**
 * Démo : la base est une PostgreSQL embarquée (PGlite) propre à chaque visiteur (voir src/demo/sandbox.ts).
 * Ce client relaie chaque requête vers le bac à sable du visiteur courant, lu dans son cookie au moment de la requête.
 * `db.execute` renvoie un tableau de lignes, comme le pilote postgres-js de la version connectée.
 */
type Target = Pick<PGlite, "query" | "exec"> & Partial<Pick<PGlite, "transaction">>;

function relay(get: () => Promise<Target>) {
  return {
    async query(text: string, params?: unknown[], options?: Record<string, unknown>) {
      const pg = await get();
      try {
        const res = await pg.query(text, params, options);
        if (options?.rowMode === "object") {
          return Object.assign([...res.rows], { rows: res.rows, fields: res.fields, affectedRows: res.affectedRows });
        }
        return res;
      } catch (e) {
        if (process.env.DEMO_SQL_DEBUG) console.error("[démo SQL]", (e as Error).message, "\n", text.slice(0, 3000));
        throw e;
      }
    },
    async exec(text: string) {
      return (await get()).exec(text);
    },
    async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const pg = await get();
      return pg.transaction!((tx: Transaction) => fn(relay(async () => tx))) as Promise<T>;
    },
  };
}

// Typé comme la version connectée (postgres-js) : db.execute renvoie un tableau de lignes.
export const db = drizzle({ client: relay(currentSandbox) as unknown as PGlite, schema }) as unknown as PostgresJsDatabase<typeof schema>;
export { schema };
