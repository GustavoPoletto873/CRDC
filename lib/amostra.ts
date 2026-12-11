// Leitura da amostra do fundo (Excel ou CSV). Roda no navegador: a planilha não vai para o servidor,
// só a lista de NU_DOCUMENTO e de cedentes.
import * as XLSX from "xlsx";

import { chaveDocumento, nomeEmpresa, type Cedente } from "./crdc/cruzamento.ts";
import { normalizar, paraTexto } from "./crdc/texto.ts";

// Nomes de coluna aceitos (comparados sem acento, maiúscula e pontuação), em ordem de preferência.
export const COLUNAS = {
  documento: [
    "nu_documento", "numero_documento", "nr_documento", "num_documento", "n_documento", "no_documento",
    "numero_do_documento", "nu_titulo", "numero_titulo", "documento",
  ],
  cedente: [
    "nome_do_cedente", "nome_cedente", "nm_cedente", "no_cedente", "razao_social_cedente", "razao_social_do_cedente", "cedente",
  ],
  cnpjCedente: [
    "cnpj_cedente", "cpf_cnpj_cedente", "cnpj_cpf_cedente", "nu_cpf_cnpj_cedente", "nr_cpf_cnpj_cedente", "cpf_cnpj_do_cedente",
    "cnpj_do_cedente", "documento_cedente", "doc_cedente", "nu_documento_cedente",
  ],
} as const;

type Campo = keyof typeof COLUNAS;

export interface Amostra {
  arquivo: string;
  aba: string;
  linhas: number;
  colunas: Partial<Record<Campo, string>>; // nome da coluna como está na planilha
  documentos: string[];
  cedentes: Cedente[];
  avisos: string[];
}

function nomeDeColuna(valor: unknown): string {
  return normalizar(valor).toLowerCase().replace(/ /g, "_");
}

function acharCabecalho(linhas: unknown[][]): { linha: number; indices: Partial<Record<Campo, number>> } | null {
  for (let i = 0; i < Math.min(linhas.length, 30); i++) {
    const nomes = (linhas[i] ?? []).map(nomeDeColuna);
    const indices: Partial<Record<Campo, number>> = {};
    for (const campo of Object.keys(COLUNAS) as Campo[]) {
      for (const apelido of COLUNAS[campo]) {
        const j = nomes.indexOf(apelido);
        if (j >= 0) {
          indices[campo] = j;
          break;
        }
      }
    }
    if (indices.documento !== undefined || indices.cedente !== undefined) return { linha: i, indices };
  }
  return null;
}

function decodificarTexto(dados: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(dados);
  } catch {
    return new TextDecoder("windows-1252").decode(dados); // CSV salvo pelo Excel em português
  }
}

export function montarAmostra(arquivo: string, aba: string, linhas: unknown[][]): Amostra | null {
  const cabecalho = acharCabecalho(linhas);
  if (!cabecalho) return null;
  const { linha, indices } = cabecalho;
  const titulos = linhas[linha] ?? [];
  const documentos: string[] = [];
  const vistosDoc = new Set<string>();
  const cedentes: Cedente[] = [];
  const vistosCed = new Set<string>();
  let semNumero = 0;
  let total = 0;

  for (const registro of linhas.slice(linha + 1)) {
    if (!registro || registro.every((v) => paraTexto(v) === "")) continue;
    total++;
    if (indices.documento !== undefined) {
      const documento = paraTexto(registro[indices.documento]);
      if (documento) {
        if (!chaveDocumento(documento)) semNumero++;
        else if (!vistosDoc.has(documento)) {
          vistosDoc.add(documento);
          documentos.push(documento);
        }
      }
    }
    if (indices.cedente !== undefined) {
      const nome = paraTexto(registro[indices.cedente]);
      const documento = indices.cnpjCedente !== undefined ? paraTexto(registro[indices.cnpjCedente]) : "";
      const chave = `${nomeEmpresa(nome)}|${documento.replace(/\D/g, "")}`;
      if (nome && !vistosCed.has(chave)) {
        vistosCed.add(chave);
        cedentes.push(documento ? { nome, documento } : { nome });
      }
    }
  }

  const avisos: string[] = [];
  if (indices.documento === undefined) avisos.push("Sem coluna NU_DOCUMENTO: só dá para buscar os termos.");
  if (indices.cedente === undefined) avisos.push("Sem coluna Nome do Cedente: só dá para buscar as duplicatas.");
  if (semNumero) avisos.push(`${semNumero} linha(s) com NU_DOCUMENTO sem número foram ignoradas.`);

  const colunas: Partial<Record<Campo, string>> = {};
  for (const [campo, j] of Object.entries(indices) as Array<[Campo, number]>) colunas[campo] = paraTexto(titulos[j]);
  return { arquivo, aba, linhas: total, colunas, documentos, cedentes, avisos };
}

export async function lerAmostra(arquivo: File): Promise<Amostra> {
  const dados = new Uint8Array(await arquivo.arrayBuffer());
  const ehTexto = /\.(csv|txt)$/i.test(arquivo.name);
  let livro: XLSX.WorkBook;
  try {
    livro = ehTexto ? XLSX.read(decodificarTexto(dados), { type: "string", raw: true }) : XLSX.read(dados, { type: "array" });
  } catch {
    throw new Error("Não consegui abrir o arquivo. Envie a amostra em Excel (.xlsx ou .xls) ou CSV.");
  }
  for (const aba of livro.SheetNames) {
    const linhas = XLSX.utils.sheet_to_json<unknown[]>(livro.Sheets[aba], { header: 1, raw: true, defval: "", blankrows: false });
    const amostra = montarAmostra(arquivo.name, aba, linhas);
    if (amostra) return amostra;
  }
  throw new Error("Não achei as colunas NU_DOCUMENTO nem Nome do Cedente. Confira se é a amostra do fundo.");
}
