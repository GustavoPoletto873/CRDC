// Administradoras atendidas. O acesso à CRDC é por certificado digital (veja certificado.ts);
// este arquivo também é usado na tela, então não pode ler variáveis de ambiente.

export const ADMINISTRADORAS = {
  azumi: "Azumi",
  planner: "Planner",
} as const;

export type Administradora = keyof typeof ADMINISTRADORAS;

export function ehAdministradora(valor: unknown): valor is Administradora {
  return typeof valor === "string" && Object.hasOwn(ADMINISTRADORAS, valor);
}
