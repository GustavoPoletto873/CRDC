// Escolha do fundo na janela "Alterar tipo de acesso" da CRDC, que é uma tabela
// NOME | CPF/CNPJ | TIPO com um botão "Alterar" em cada linha. O mesmo nome pode
// aparecer mais de uma vez (com CNPJ ou tipo diferentes), então a lista do app mostra
// "NOME — CNPJ — TIPO" e a busca aceita nome, CNPJ ou essa linha inteira.
import { somenteDigitos } from "./cruzamento.ts";
import { normalizar, opcoesParecidas } from "./texto.ts";

export interface Entidade {
  nome: string;
  documento: string; // CPF/CNPJ como aparece no portal
  tipo: string;
}

const SEPARADOR = " — ";
const DOCUMENTO = /\d[\d.\-/ ]{9,20}\d/g;

export function rotuloEntidade(e: Entidade): string {
  return [e.nome, e.documento, e.tipo].map((p) => p.trim()).filter(Boolean).join(SEPARADOR);
}

function documentosDoTexto(texto: string): string[] {
  return (texto.match(DOCUMENTO) ?? []).map(somenteDigitos).filter((d) => d.length === 11 || d.length === 14);
}

/** Só a parte do nome (sem CNPJ e sem tipo), para usar no campo NOME da janela. */
export function nomeProcurado(texto: string): string {
  return texto.split(SEPARADOR)[0].replace(DOCUMENTO, " ").replace(/\s+/g, " ").trim();
}

export type Escolha = { indice: number } | { erro: string; naoAchou?: boolean };

export function escolherEntidade(lista: Entidade[], procurado: string): Escolha {
  const alvo = normalizar(procurado);
  if (!alvo) return { erro: "Informe o fundo." };
  const naoAchei = {
    erro: `Não encontrei o fundo "${procurado}" na lista da CRDC. Use "Carregar fundos" para ver os nomes.`,
    naoAchou: true,
  };

  // 1) a linha inteira, como a lista do app mostra
  const iguais = lista.flatMap((e, i) => (normalizar(rotuloEntidade(e)) === alvo ? [i] : []));
  if (iguais.length) return { indice: iguais[0] };

  // 2) CNPJ/CPF, se foi escrito; se não, o nome
  let candidatos: number[];
  const documentos = documentosDoTexto(procurado);
  if (documentos.length) {
    candidatos = lista.flatMap((e, i) => (documentos.includes(somenteDigitos(e.documento)) ? [i] : []));
  } else {
    const todosOsNomes = lista.map((e) => e.nome);
    let { indices, exato } = opcoesParecidas(todosOsNomes, nomeProcurado(procurado));
    if (!indices.length) {
      // "FIDC OMEGA cedente": tira o tipo do fim e tenta de novo
      for (const tipo of new Set(lista.map((e) => normalizar(e.tipo)).filter(Boolean))) {
        if (alvo.endsWith(` ${tipo}`)) ({ indices, exato } = opcoesParecidas(todosOsNomes, alvo.slice(0, -tipo.length - 1)));
        if (indices.length) break;
      }
    }
    candidatos = indices;
    const nomes = new Set(indices.map((i) => normalizar(lista[i].nome)));
    if (!exato && nomes.size > 1) {
      const exemplos = [...new Set(indices.map((i) => lista[i].nome))].slice(0, 8).join("; ");
      return { erro: `Mais de um fundo contém "${procurado}": ${exemplos}. Escreva o nome completo ou escolha na lista.` };
    }
  }
  if (!candidatos.length) return naoAchei;

  // 3) o tipo, se foi escrito
  if (candidatos.length > 1) {
    const porTipo = candidatos.filter((i) => lista[i].tipo && alvo.includes(normalizar(lista[i].tipo)));
    if (porTipo.length) candidatos = porTipo;
  }

  const distintos = [...new Set(candidatos.map((i) => normalizar(rotuloEntidade(lista[i]))))];
  if (distintos.length > 1) {
    const opcoes = [...new Set(candidatos.map((i) => rotuloEntidade(lista[i])))].slice(0, 8).join("; ");
    return {
      erro: `"${procurado}" aparece mais de uma vez na CRDC: ${opcoes}. Escolha a linha certa em "Carregar fundos" ou escreva o CNPJ.`,
    };
  }
  return { indice: candidatos[0] };
}

/** Lê a tabela da janela (cabeçalho + células) como entidades, uma por linha, na mesma ordem. */
export function entidadesDaTabela(cabecalho: string[], linhas: string[][]): Entidade[] {
  const coluna = (teste: (n: string) => boolean) => cabecalho.findIndex((c) => teste(normalizar(c)));
  const iDocumento = coluna((n) => n.includes("CNPJ") || n === "CPF" || n.includes("DOCUMENTO"));
  const iNome = coluna((n) => n === "NOME" || n.startsWith("NOME ") || n === "RAZAO SOCIAL" || n === "PARTICIPANTE");
  const iTipo = coluna((n) => n === "TIPO" || n.startsWith("TIPO "));
  return linhas.map((celulas) => ({
    nome: (celulas[iNome >= 0 ? iNome : 0] ?? "").trim(),
    documento: iDocumento >= 0 ? (celulas[iDocumento] ?? "").trim() : "",
    tipo: iTipo >= 0 ? (celulas[iTipo] ?? "").trim() : "",
  }));
}
