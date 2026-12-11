// Credenciais da CRDC por administradora. Os valores ficam só nas variáveis de ambiente
// (na Vercel: Settings > Environment Variables). O que muda entre Azumi e Planner é só o acesso.
import type { Acesso } from "./portal.ts";

export const ADMINISTRADORAS = {
  azumi: "Azumi",
  planner: "Planner",
} as const;

export type Administradora = keyof typeof ADMINISTRADORAS;

export function ehAdministradora(valor: unknown): valor is Administradora {
  return typeof valor === "string" && Object.hasOwn(ADMINISTRADORAS, valor);
}

export function acessoDa(administradora: Administradora): Acesso {
  const prefixo = `CRDC_${administradora.toUpperCase()}_`;
  return {
    nome: ADMINISTRADORAS[administradora],
    usuario: (process.env[`${prefixo}USUARIO`] ?? "").trim(),
    senha: process.env[`${prefixo}SENHA`] ?? "",
  };
}
