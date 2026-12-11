import { NextResponse, type NextRequest } from "next/server";

import { ehAdministradora } from "@/lib/crdc/acesso.ts";
import { acessoDa } from "@/lib/crdc/certificado.ts";
import { erroDoServidor } from "@/lib/crdc/erro-servidor.ts";
import type { Cedente } from "@/lib/crdc/cruzamento.ts";
import { MAXIMO_DIAS_NO_PERIODO, type Janela } from "@/lib/crdc/periodos.ts";
import type { PedidoLote } from "@/lib/crdc/tipos.ts";
import { COOKIE_SESSAO, sessaoValida } from "@/lib/sessao.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const DATA = /^\d{4}-\d{2}-\d{2}$/;

function textos(valor: unknown, maximo: number, tamanho: number): string[] | null {
  if (valor === undefined) return [];
  if (!Array.isArray(valor) || valor.length > maximo) return null;
  return valor.every((v) => typeof v === "string" && v.length <= tamanho) ? (valor as string[]) : null;
}

function validar(corpo: unknown): PedidoLote | string {
  if (!corpo || typeof corpo !== "object") return "Pedido vazio.";
  const c = corpo as Record<string, unknown>;
  if (!ehAdministradora(c.administradora)) return "Escolha Azumi ou Planner.";
  if (typeof c.fundo !== "string" || !c.fundo.trim() || c.fundo.length > 200) return "Informe o fundo.";
  if (c.tela !== "duplicatas" && c.tela !== "termos") return "Escolha o que buscar.";

  const janelas = c.janelas;
  if (!Array.isArray(janelas) || !janelas.length || janelas.length > MAXIMO_DIAS_NO_PERIODO) return "Período inválido.";
  const janelasOk = janelas.every(
    (j) => j && typeof j === "object" && DATA.test(String((j as Janela).de)) && DATA.test(String((j as Janela).ate)),
  );
  if (!janelasOk) return "Período inválido.";

  const documentos = textos(c.documentos, 50_000, 100);
  const ignorar = textos(c.ignorar, 200_000, 40);
  if (!documentos || !ignorar) return "Lista de documentos inválida.";

  let cedentes: Cedente[] = [];
  if (c.cedentes !== undefined) {
    if (!Array.isArray(c.cedentes) || c.cedentes.length > 20_000) return "Lista de cedentes inválida.";
    cedentes = c.cedentes.filter(
      (x): x is Cedente =>
        !!x && typeof x.nome === "string" && x.nome.length <= 300 && (x.documento === undefined || typeof x.documento === "string"),
    );
  }
  if (c.tela === "duplicatas" && !documentos.length) return "A amostra não tem NU_DOCUMENTO para buscar.";
  if (c.tela === "termos" && !cedentes.length) return "A amostra não tem cedentes para buscar.";

  return {
    administradora: c.administradora,
    fundo: c.fundo.trim(),
    tela: c.tela,
    janelas: (janelas as Janela[]).map((j) => ({ de: j.de, ate: j.ate })),
    documentos,
    cedentes,
    ignorar,
  };
}

export async function POST(request: NextRequest) {
  if (!(await sessaoValida(request.cookies.get(COOKIE_SESSAO)?.value))) {
    return NextResponse.json({ erro: "Sua sessão terminou. Entre de novo." }, { status: 401 });
  }
  const pedido = validar(await request.json().catch(() => null));
  if (typeof pedido === "string") return NextResponse.json({ erro: pedido }, { status: 400 });
  const acesso = acessoDa(pedido.administradora as Parameters<typeof acessoDa>[0]);
  try {
    const { executarLote } = await import("@/lib/crdc/lote.ts");
    return NextResponse.json(await executarLote(pedido, acesso));
  } catch (e) {
    return NextResponse.json({ erro: erroDoServidor(e) }, { status: 500 });
  }
}
