import { NextResponse, type NextRequest } from "next/server";

import { COOKIE_SESSAO, configuracaoFaltando, criarSessao, senhaConfere } from "@/lib/sessao.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const faltando = configuracaoFaltando();
  if (faltando.length) {
    return NextResponse.json(
      { erro: `O app ainda não foi configurado. Falta nas variáveis da Vercel: ${faltando.join(", ")}.` },
      { status: 500 },
    );
  }
  const corpo = (await request.json().catch(() => null)) as { senha?: unknown } | null;
  const senha = typeof corpo?.senha === "string" ? corpo.senha : "";
  if (!(await senhaConfere(senha))) {
    await new Promise((r) => setTimeout(r, 800)); // atrasa quem tenta adivinhar
    return NextResponse.json({ erro: "Senha incorreta." }, { status: 401 });
  }
  const { valor, maxAge } = await criarSessao();
  const resposta = NextResponse.json({ ok: true });
  resposta.cookies.set(COOKIE_SESSAO, valor, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge,
  });
  return resposta;
}

export async function DELETE() {
  const resposta = NextResponse.json({ ok: true });
  resposta.cookies.delete(COOKIE_SESSAO);
  return resposta;
}
