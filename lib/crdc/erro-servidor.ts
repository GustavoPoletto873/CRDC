// Mensagem de um erro inesperado no servidor, para aparecer na tela (e no log da Vercel).
export function erroDoServidor(e: unknown): string {
  console.error(e);
  const texto = e instanceof Error ? e.message : String(e);
  return `Erro no servidor: ${texto.split("\n")[0].slice(0, 300)}`;
}
