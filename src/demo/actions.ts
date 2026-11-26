"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DEMO_AS_COOKIE, SESSION_COOKIE } from "@/lib/auth/session";
import { resetCurrentSandbox } from "./sandbox";

/** Démo : visiter le portail sous un autre profil (founder, admin, membre, invité). */
export async function setDemoProfile(fd: FormData) {
  const id = String(fd.get("profile") ?? "");
  const jar = await cookies();
  if (/^[0-9a-f-]{36}$/.test(id)) jar.set(DEMO_AS_COOKIE, id, { httpOnly: true, sameSite: "lax", path: "/" });
  jar.delete(SESSION_COOKIE);
  redirect(String(fd.get("back") ?? "/").startsWith("/") ? String(fd.get("back") ?? "/") : "/");
}

/** Démo : effacer ses modifications (le bac à sable repart des données d'origine). */
export async function resetDemo() {
  await resetCurrentSandbox();
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(DEMO_AS_COOKIE);
  redirect("/?demo=reinitialisee");
}
