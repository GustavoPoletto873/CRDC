// Login do app: uma senha (APP_SENHA) e um cookie assinado com APP_SEGREDO.
// Usa Web Crypto, que funciona tanto no proxy quanto nas rotas.

export const COOKIE_SESSAO = "crdc_sessao";
const DURACAO_S = 12 * 60 * 60;
const codificador = new TextEncoder();

/** Variáveis que faltam para o login funcionar. */
export function configuracaoFaltando(): string[] {
  const faltando: string[] = [];
  if (!process.env.APP_SENHA) faltando.push("APP_SENHA");
  if ((process.env.APP_SEGREDO ?? "").length < 32) faltando.push("APP_SEGREDO (mínimo 32 caracteres)");
  return faltando;
}

async function assinar(texto: string): Promise<string | null> {
  const segredo = process.env.APP_SEGREDO ?? "";
  if (segredo.length < 32) return null;
  const chave = await crypto.subtle.importKey("raw", codificador.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const assinatura = await crypto.subtle.sign("HMAC", chave, codificador.encode(texto));
  return Array.from(new Uint8Array(assinatura), (b) => b.toString(16).padStart(2, "0")).join("");
}

function iguais(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferenca === 0;
}

export async function senhaConfere(digitada: string): Promise<boolean> {
  const senha = process.env.APP_SENHA;
  if (!senha) return false;
  // Compara as assinaturas, que têm sempre o mesmo tamanho.
  const [a, b] = await Promise.all([assinar(`senha:${digitada}`), assinar(`senha:${senha}`)]);
  return !!a && !!b && iguais(a, b);
}

export async function criarSessao(): Promise<{ valor: string; maxAge: number }> {
  const expira = String(Math.floor(Date.now() / 1000) + DURACAO_S);
  const assinatura = await assinar(expira);
  if (!assinatura) throw new Error("APP_SEGREDO não configurado.");
  return { valor: `${expira}.${assinatura}`, maxAge: DURACAO_S };
}

export async function sessaoValida(valor: string | undefined): Promise<boolean> {
  if (!valor) return false;
  const [expira, assinatura] = valor.split(".");
  if (!expira || !assinatura || !/^\d+$/.test(expira)) return false;
  if (Number(expira) < Date.now() / 1000) return false;
  const esperada = await assinar(expira);
  return !!esperada && iguais(esperada, assinatura);
}
