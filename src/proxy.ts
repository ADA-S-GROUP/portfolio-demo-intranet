import { NextResponse, type NextRequest } from "next/server";

/**
 * Démo : chaque visiteur reçoit un identifiant de bac à sable (cookie), qui désigne sa copie de la base en mémoire.
 * Posé dès la première requête, y compris sur la requête en cours.
 */
const COOKIE = "demo_sandbox";

export function proxy(req: NextRequest) {
  if (req.cookies.get(COOKIE)?.value) return NextResponse.next();
  const id = crypto.randomUUID().replace(/-/g, "");
  const headers = new Headers(req.headers);
  headers.set("cookie", [req.headers.get("cookie"), `${COOKIE}=${id}`].filter(Boolean).join("; "));
  const res = NextResponse.next({ request: { headers } });
  res.cookies.set(COOKIE, id, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 12 });
  return res;
}

export const config = { matcher: ["/((?!_next/|favicon|.*\.(?:png|svg|ico|jpg|webp|woff2?)$).*)"] };
