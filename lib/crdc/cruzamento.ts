// Regras de cruzamento entre a amostra do fundo e o que aparece no portal da CRDC.
import { normalizar, paraTexto } from "./texto.ts";

/**
 * Número usado para cruzar o NU_DOCUMENTO da amostra com o Nº NFE do portal.
 * Só os dígitos, sem zeros à esquerda. Se houver parcela ("12345/1", "12345-01"),
 * vale o número antes da barra ou do hífen.
 */
export function chaveDocumento(valor: unknown): string {
  const base = paraTexto(valor).split(/[/-]/, 1)[0] ?? "";
  return base.replace(/\D/g, "").replace(/^0+/, "");
}

/** Lista de NU_DOCUMENTO da amostra, pronta para procurar pelo Nº NFE. */
export class IndiceDocumentos {
  private porChave = new Map<string, string[]>();

  constructor(documentos: string[]) {
    for (const documento of documentos) {
      const chave = chaveDocumento(documento);
      if (!chave) continue;
      const lista = this.porChave.get(chave) ?? [];
      if (!lista.includes(documento)) lista.push(documento);
      this.porChave.set(chave, lista);
    }
  }

  /** NU_DOCUMENTO da amostra que batem com o Nº NFE (vazio se nenhum). */
  procurar(nfe: string): string[] {
    return this.porChave.get(chaveDocumento(nfe)) ?? [];
  }

  remover(nfe: string): void {
    this.porChave.delete(chaveDocumento(nfe));
  }

  get vazio(): boolean {
    return this.porChave.size === 0;
  }
}

const CNPJ_OU_CPF = /\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}|\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g;
const SUFIXOS = new Set(["LTDA", "ME", "EPP", "EIRELI", "SA", "SLU"]);

/** CNPJ ou CPF que aparece no texto, só dígitos e sem zeros à esquerda. */
export function documentoNoTexto(texto: unknown): string {
  const achado = paraTexto(texto).match(CNPJ_OU_CPF);
  return achado ? somenteDigitos(achado[0]) : "";
}

export function somenteDigitos(valor: unknown): string {
  return paraTexto(valor).replace(/\D/g, "").replace(/^0+/, "");
}

/**
 * Nome da empresa pronto para comparar: sem acentos, sem pontuação, sem CNPJ
 * e sem LTDA, ME, EPP, EIRELI ou S/A no final.
 */
export function nomeEmpresa(texto: unknown): string {
  const semDocumento = paraTexto(texto).replace(CNPJ_OU_CPF, " ").replace(/\bS\s*[/.]\s*A\b\.?/gi, " SA ");
  const palavras = normalizar(semDocumento).split(" ").filter(Boolean);
  for (;;) {
    const ultima = palavras[palavras.length - 1];
    if (ultima && SUFIXOS.has(ultima)) palavras.pop();
    else if (ultima === "A" && palavras[palavras.length - 2] === "S") palavras.splice(-2);
    else break;
  }
  return palavras.join(" ");
}

export interface Cedente {
  nome: string;
  documento?: string;
}

export interface Correspondencia {
  cedente: Cedente;
  criterio: "CNPJ/CPF" | "Nome igual" | "Nome parecido (conferir)";
}

/** Cedentes da amostra, prontos para procurar pelo Emitente do termo. */
export class IndiceCedentes {
  private porDocumento = new Map<string, Cedente>();
  private porNome = new Map<string, Cedente>();

  constructor(cedentes: Cedente[]) {
    for (const cedente of cedentes) {
      const documento = somenteDigitos(cedente.documento);
      if (documento.length >= 9 && !this.porDocumento.has(documento)) this.porDocumento.set(documento, cedente);
      const nome = nomeEmpresa(cedente.nome);
      if (nome && !this.porNome.has(nome)) this.porNome.set(nome, cedente);
    }
  }

  procurar(emitente: string): Correspondencia | null {
    const documento = documentoNoTexto(emitente);
    const porDocumento = documento ? this.porDocumento.get(documento) : undefined;
    if (porDocumento) return { cedente: porDocumento, criterio: "CNPJ/CPF" };

    const nome = nomeEmpresa(emitente);
    if (!nome) return null;
    const igual = this.porNome.get(nome);
    if (igual) return { cedente: igual, criterio: "Nome igual" };

    // A tela costuma cortar nomes longos ("EMPRESA X COMERCIO DE ALIM...").
    // Só aceita se um nome começar com o outro, tiver pelo menos 10 letras e houver um único candidato.
    const candidatos = [...this.porNome].filter(([outro]) => {
      const menor = outro.length < nome.length ? outro : nome;
      return menor.length >= 10 && (outro.startsWith(nome) || nome.startsWith(outro));
    });
    if (candidatos.length === 1) return { cedente: candidatos[0][1], criterio: "Nome parecido (conferir)" };
    return null;
  }
}
