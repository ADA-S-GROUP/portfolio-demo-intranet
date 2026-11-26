import "server-only";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { displayName } from "@/lib/tickets";

/** Consignes du process KYC et commentaires types (tables kyc_guidelines / kyc_comments), dans leur ordre. */

export type KycGuideline = { id: string; title: string; body: string; updatedAt: string; updatedBy: string | null };
export type KycComment = { id: string; useCase: string | null; body: string; uses: number; updatedAt: string; updatedBy: string | null };

const g = schema.kycGuidelines;
const c = schema.kycComments;
const u = schema.users;
const who = (email: string | null, name: string | null) => (email ? displayName(email, name) : null);

export async function getKycGuidelines(): Promise<KycGuideline[]> {
  const rows = await db
    .select({ id: g.id, title: g.title, body: g.body, updatedAt: g.updatedAt, email: u.email, name: u.name })
    .from(g)
    .leftJoin(u, eq(u.id, g.updatedBy))
    .orderBy(asc(g.position), asc(g.createdAt));
  return rows.map((r) => ({ id: r.id, title: r.title, body: r.body, updatedAt: r.updatedAt.toISOString(), updatedBy: who(r.email, r.name) }));
}

export async function getKycComments(): Promise<KycComment[]> {
  const rows = await db
    .select({ id: c.id, useCase: c.useCase, body: c.body, uses: c.uses, updatedAt: c.updatedAt, email: u.email, name: u.name })
    .from(c)
    .leftJoin(u, eq(u.id, c.updatedBy))
    .orderBy(asc(c.position), asc(c.createdAt));
  return rows.map((r) => ({ id: r.id, useCase: r.useCase, body: r.body, uses: r.uses, updatedAt: r.updatedAt.toISOString(), updatedBy: who(r.email, r.name) }));
}
