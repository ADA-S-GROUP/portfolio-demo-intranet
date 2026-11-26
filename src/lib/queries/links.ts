import "server-only";
import { asc } from "drizzle-orm";
import { db, schema } from "@/lib/db";

export type LinkRow = {
  id: string;
  operationId: string | null;
  type: string;
  url: string;
  downloadable: boolean;
  note: string | null;
};

/** Tous les liens (quelques dizaines) ; le regroupement par opération se fait dans la page. */
export async function getLinks(): Promise<LinkRow[]> {
  return db
    .select({
      id: schema.operationLinks.id,
      operationId: schema.operationLinks.operationId,
      type: schema.operationLinks.type,
      url: schema.operationLinks.url,
      downloadable: schema.operationLinks.downloadable,
      note: schema.operationLinks.note,
    })
    .from(schema.operationLinks)
    .orderBy(asc(schema.operationLinks.createdAt), asc(schema.operationLinks.type));
}
