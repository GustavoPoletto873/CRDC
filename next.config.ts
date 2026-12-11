import type { NextConfig } from "next";

// O Chromium do @sparticuz/chromium fica em node_modules/@sparticuz/chromium/bin.
// Ele não é importado como código, então é preciso mandar a Vercel incluir a pasta.
const chromiumBin = ["./node_modules/@sparticuz/chromium/bin/**"];

const nextConfig: NextConfig = {
  serverExternalPackages: ["@sparticuz/chromium", "playwright-core"],
  outputFileTracingIncludes: {
    "/api/buscar": chromiumBin,
    "/api/fundos": chromiumBin,
  },
};

export default nextConfig;
