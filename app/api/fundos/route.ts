import { NextResponse, type NextRequest } from "next/server";

import { ehAdministradora } from "@/lib/crdc/acesso.ts";
import { acessoDa } from "@/lib/crdc/certificado.ts";
import { erroDoServidor } from "@/lib/crdc/erro-servidor.ts";
import { COOKIE_SESSAO, sessaoValida } from "@/lib/sessao.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  if (!(await sessaoValida(request.cookies.get(COOKIE_SESSAO)?.value))) {
    return NextResponse.json({ erro: "Sua sessão terminou. Entre de novo." }, { status: 401 });
  }
  const corpo = (await request.json().catch(() => null)) as { administradora?: unknown } | null;
  if (!ehAdministradora(corpo?.administradora)) {
    return NextResponse.json({ erro: "Escolha Azumi ou Planner." }, { status: 400 });
  }
  try {
    // Importado aqui para que um erro ao carregar o navegador volte como mensagem, e não como "500" vazio.
    const { listarFundos } = await import("@/lib/crdc/lote.ts");
    return NextResponse.json(await listarFundos(acessoDa(corpo.administradora)));
  } catch (e) {
    return NextResponse.json({ erro: erroDoServidor(e) }, { status: 500 });
  }
}
