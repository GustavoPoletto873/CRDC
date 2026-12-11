// Confere o certificado da CRDC e, com --portal, entra na CRDC de verdade e lista a janela
// "Alterar" (só lê: não troca de fundo, não filtra, não baixa nada).
//
// Rodar no computador, com CRDC_CERTIFICADO_ARQUIVO e CRDC_CERTIFICADO_SENHA no .env.local:
//   npm run testar:certificado                (só abre o arquivo com a senha)
//   npm run testar:certificado -- --portal    (entra na CRDC e lista os fundos)
//   acrescente --planner para usar as variáveis da Planner, se forem diferentes
import { mkdirSync, writeFileSync } from "node:fs";

import { acessoDa, descreverCertificado } from "../lib/crdc/certificado.ts";
import { listarFundos } from "../lib/crdc/lote.ts";

const administradora = process.argv.includes("--planner") ? "planner" : "azumi";
const acesso = acessoDa(administradora);
if (acesso.certificado) console.log(`Certificado: ${descreverCertificado(acesso.certificado)}`);
if (acesso.problema) {
  console.error(`Problema: ${acesso.problema}`);
  process.exit(1);
}
if (!process.argv.includes("--portal")) {
  console.log("O arquivo e a senha estão certos. Para testar na CRDC: npm run testar:certificado -- --portal");
  process.exit(0);
}

console.log("Entrando na CRDC (só leitura)...");
const resposta = await listarFundos(acesso);
if (resposta.erro) {
  console.error(`Erro (${resposta.erro.etapa}): ${resposta.erro.mensagem}`);
  if (resposta.erro.print) {
    mkdirSync("saida", { recursive: true });
    writeFileSync("saida/tela-do-erro.jpg", Buffer.from(resposta.erro.print, "base64"));
    console.error("A tela do portal no momento do erro ficou em saida/tela-do-erro.jpg");
  }
  process.exit(1);
}
console.log(`${resposta.fundos.length} opção(ões) na janela "Alterar":`);
for (const fundo of resposta.fundos) console.log(`  ${fundo}`);
