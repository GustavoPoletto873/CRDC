import { chromium, type Browser } from "playwright-core";

/**
 * Na Vercel usa o Chromium do @sparticuz/chromium (feito para funções serverless).
 * No computador usa o indicado em CHROMIUM_PATH ou, sem ele, o Google Chrome instalado.
 */
export async function abrirNavegador(): Promise<Browser> {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    const { default: serverless } = await import("@sparticuz/chromium");
    return chromium.launch({
      args: serverless.args,
      executablePath: await serverless.executablePath(),
      headless: true,
    });
  }
  const caminho = process.env.CHROMIUM_PATH;
  return chromium.launch({
    headless: process.env.CRDC_NAVEGADOR_VISIVEL !== "1",
    ...(caminho ? { executablePath: caminho } : { channel: "chrome" }),
  });
}
