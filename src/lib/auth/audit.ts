import "server-only";
import { headers } from "next/headers";
import { db, schema } from "../db";

export async function clientInfo() {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
  return { ip, userAgent: h.get("user-agent")?.slice(0, 300) ?? null };
}

export async function audit(type: string, email: string | null, meta?: Record<string, unknown>) {
  try {
    const { ip } = await clientInfo();
    await db.insert(schema.authEvents).values({ type, email, ip, meta: meta ?? null });
  } catch (e) {
    console.error("[audit]", e);
  }
}
