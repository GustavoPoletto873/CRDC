import type { NextConfig } from "next";

// Arquivos que as rotas do navegador leem sem "importar" (o rastreamento do Next não os vê),
// então é preciso mandar a Vercel incluir:
// - o Chromium do @sparticuz/chromium, em node_modules/@sparticuz/chromium/bin;
// - o playwright-core inteiro (ele lê browsers.json e outros arquivos pelo caminho).
const arquivosDoNavegador = ["./node_modules/@sparticuz/chromium/bin/**", "./node_modules/playwright-core/**"];

const nextConfig: NextConfig = {
  serverExternalPackages: ["@sparticuz/chromium", "playwright-core"],
  outputFileTracingIncludes: {
    "/api/buscar": arquivosDoNavegador,
    "/api/fundos": arquivosDoNavegador,
  },
};

export default nextConfig;
