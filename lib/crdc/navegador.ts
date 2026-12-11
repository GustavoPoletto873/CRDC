import { chromium, type Browser } from "playwright-core";

/**
 * Na Vercel usa o Chromium do @sparticuz/chromium (feito para funções serverless).
 * No computador usa o Chromium do Playwright, ou o indicado em CHROMIUM_PATH.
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
  return chromium.launch({
    headless: process.env.CRDC_NAVEGADOR_VISIVEL !== "1",
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
}
