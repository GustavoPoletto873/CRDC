// Utilidades de texto usadas no navegador e no servidor.

/** Valor de planilha como texto: 123456 (número) vira "123456". */
export function paraTexto(valor: unknown): string {
  if (valor === null || valor === undefined) return "";
  return String(valor).trim();
}

/** Maiúsculas, sem acentos e sem pontuação, com espaços simples. */
export function normalizar(valor: unknown): string {
  return paraTexto(valor)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

/** Texto seguro para usar como nome de arquivo no Windows. */
export function nomeDeArquivo(texto: string, limite = 90): string {
  const limpo = texto
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limite)
    .replace(/^[ ._]+|[ ._]+$/g, "");
  return limpo || "sem_nome";
}

/**
 * Quais opções de uma lista batem com o texto procurado.
 * Primeiro as iguais (sem ligar para acento e maiúscula); se não houver, as que contêm o texto.
 */
export function opcoesParecidas(opcoes: string[], procurado: string): { indices: number[]; exato: boolean } {
  const alvo = normalizar(procurado);
  if (!alvo) return { indices: [], exato: false };
  const normalizadas = opcoes.map(normalizar);
  const iguais = normalizadas.flatMap((n, i) => (n === alvo ? [i] : []));
  if (iguais.length) return { indices: iguais, exato: true };
  return { indices: normalizadas.flatMap((n, i) => (n.includes(alvo) ? [i] : [])), exato: false };
}
