import { NextResponse, type NextRequest } from "next/server";

import { COOKIE_SESSAO, sessaoValida } from "./lib/sessao.ts";

// Ninguém usa o app sem a senha: ele tem acesso à CRDC das administradoras.
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/login" || pathname === "/api/entrar") return NextResponse.next();
  if (await sessaoValida(request.cookies.get(COOKIE_SESSAO)?.value)) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ erro: "Sua sessão terminou. Entre de novo." }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
