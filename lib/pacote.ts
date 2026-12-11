// Monta o ZIP final no navegador: PDFs/XMLs separados por tela + relatorio.xlsx.
import JSZip from "jszip";
import * as XLSX from "xlsx";

import type { Amostra } from "./amostra.ts";
import { formatarData, rotulo } from "./crdc/periodos.ts";
import { nomeDeArquivo } from "./crdc/texto.ts";
import type { Achado, ResultadoJanela, Tela } from "./crdc/tipos.ts";

export interface Execucao {
  administradora: string;
  fundo: string;
  de: string;
  ate: string;
  telas: Tela[];
  amostra: Amostra;
  achados: Achado[];
  dias: Array<ResultadoJanela & { tela: Tela }>;
}

const PASTA: Record<Tela, string> = { duplicatas: "duplicatas", termos: "termos" };

/** Nome de cada arquivo dentro do ZIP, sem repetir. */
function nomesNoZip(achados: Achado[]): Map<Achado, string[]> {
  const usados = new Set<string>();
  const nomes = new Map<Achado, string[]>();
  for (const achado of achados) {
    nomes.set(
      achado,
      achado.arquivos.map((arquivo) => {
        const ponto = arquivo.nome.lastIndexOf(".");
        const base = nomeDeArquivo(ponto > 0 ? arquivo.nome.slice(0, ponto) : arquivo.nome);
        const ext = ponto > 0 ? arquivo.nome.slice(ponto) : "";
        let nome = `${PASTA[achado.tela]}/${base}${ext}`;
        for (let n = 2; usados.has(nome.toLowerCase()); n++) nome = `${PASTA[achado.tela]}/${base} (${n})${ext}`;
        usados.add(nome.toLowerCase());
        return nome;
      }),
    );
  }
  return nomes;
}

function aba(linhas: unknown[][], larguras: number[]): XLSX.WorkSheet {
  const planilha = XLSX.utils.aoa_to_sheet(linhas);
  planilha["!cols"] = larguras.map((wch) => ({ wch }));
  return planilha;
}

function arquivosDoTipo(achado: Achado, nomes: string[], tipo: string): string {
  return achado.arquivos.flatMap((a, i) => (a.tipo === tipo ? [nomes[i]] : [])).join(", ");
}

export function montarRelatorio(execucao: Execucao, nomes = nomesNoZip(execucao.achados)): XLSX.WorkBook {
  const { amostra, achados, telas } = execucao;
  const livro = XLSX.utils.book_new();
  const duplicatas = achados.filter((a) => a.tela === "duplicatas");
  const termos = achados.filter((a) => a.tela === "termos");

  const resumo: unknown[][] = [
    ["Administradora", execucao.administradora],
    ["Fundo", execucao.fundo],
    ["Período", `${formatarData(execucao.de)} a ${formatarData(execucao.ate)}`],
    ["Amostra", `${amostra.arquivo} (aba ${amostra.aba})`],
    ["Gerado em", new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })],
    [],
    ["NU_DOCUMENTO na amostra", amostra.documentos.length],
    ["NU_DOCUMENTO encontrados", new Set(duplicatas.flatMap((a) => a.documentos ?? [])).size],
    ["Cedentes na amostra", amostra.cedentes.length],
    ["Termos encontrados", termos.length],
    ["Dias com erro", execucao.dias.filter((d) => d.erro).length],
  ];
  XLSX.utils.book_append_sheet(livro, aba(resumo, [26, 60]), "Resumo");

  if (telas.includes("duplicatas")) {
    const linhas: unknown[][] = [["NU_DOCUMENTO", "Situação", "Dia no portal", "Nº NFE no portal", "PDF/A", "XML", "Observação"]];
    for (const documento of amostra.documentos) {
      const deste = duplicatas.filter((a) => a.documentos?.includes(documento));
      if (!deste.length) linhas.push([documento, "Não encontrado no período"]);
      for (const a of deste) {
        const n = nomes.get(a) ?? [];
        linhas.push([documento, "Encontrado", rotulo(a.janela), a.chavePortal, arquivosDoTipo(a, n, "pdf"), arquivosDoTipo(a, n, "xml"), a.observacao]);
      }
    }
    XLSX.utils.book_append_sheet(livro, aba(linhas, [20, 24, 14, 18, 50, 50, 40]), "Duplicatas");
  }

  if (telas.includes("termos")) {
    const linhas: unknown[][] = [["Cedente na amostra", "Situação", "Dia no portal", "Emitente no portal", "Como bateu", "PDF/A", "Observação"]];
    for (const cedente of amostra.cedentes) {
      const deste = termos.filter((a) => a.cedente === cedente.nome);
      if (!deste.length) linhas.push([cedente.nome, "Sem termo no período"]);
      for (const a of deste) {
        linhas.push([cedente.nome, "Encontrado", rotulo(a.janela), a.chavePortal, a.criterio ?? "", arquivosDoTipo(a, nomes.get(a) ?? [], "pdf"), a.observacao]);
      }
    }
    XLSX.utils.book_append_sheet(livro, aba(linhas, [40, 22, 14, 40, 24, 50, 40]), "Termos");
  }

  const dias: unknown[][] = [["Tela", "Dia", "Linhas no portal", "Da amostra", "Erro"]];
  for (const d of execucao.dias) {
    dias.push([d.tela === "duplicatas" ? "Duplicatas" : "Termos", rotulo(d.janela), d.linhas, d.achados, d.erro ?? ""]);
  }
  XLSX.utils.book_append_sheet(livro, aba(dias, [12, 24, 16, 12, 80]), "Dias");
  return livro;
}

export async function montarZip(execucao: Execucao): Promise<Blob> {
  const zip = new JSZip();
  const nomes = nomesNoZip(execucao.achados);
  for (const achado of execucao.achados) {
    const destino = nomes.get(achado) ?? [];
    achado.arquivos.forEach((arquivo, i) => zip.file(destino[i], arquivo.base64, { base64: true }));
  }
  const relatorio = XLSX.write(montarRelatorio(execucao, nomes), { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  zip.file("relatorio.xlsx", relatorio);
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}

export function nomeDoZip(execucao: Execucao): string {
  return `${nomeDeArquivo(`CRDC_${execucao.administradora}_${execucao.fundo}_${execucao.de}_a_${execucao.ate}`)}.zip`;
}
