// Teste de ponta a ponta contra um portal simulado (tests/portal-simulado/index.html).
// Não testa a CRDC de verdade: confere que o fluxo (login, fundo, INFO, menus, calendário,
// paginação, downloads, retomada) funciona do começo ao fim.
// Rodar: npm run test:portal   (use CHROMIUM_PATH se o Chromium do Playwright não estiver instalado)
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { chromium } from "playwright-core";

import { executarLote, listarFundos } from "../lib/crdc/lote.ts";
import { dividirPeriodo } from "../lib/crdc/periodos.ts";
import type { RespostaLote } from "../lib/crdc/tipos.ts";

const url = pathToFileURL(resolve("tests/portal-simulado/index.html")).href;
const abrir = () =>
  chromium.launch({
    headless: process.env.CRDC_NAVEGADOR_VISIVEL !== "1",
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
const acesso = { nome: "Teste", usuario: "usuario-teste", senha: "senha-teste" };
const janelas = dividirPeriodo("2026-09-15", "2026-09-17");
const fundo = "FIDC BETA RECEBIVEIS"; // existe também "FIDC BETA RECEBIVEIS II"

function ehPdf(base64: string) {
  return Buffer.from(base64, "base64").subarray(0, 4).toString() === "%PDF";
}

function mostrar(titulo: string, r: RespostaLote) {
  console.log(`\n=== ${titulo} ===\n${r.log.join("\n")}`);
  if (r.erro) console.log("ERRO:", r.erro.etapa, r.erro.mensagem);
}

async function etapa(nome: string, fn: () => Promise<void>) {
  const inicio = Date.now();
  await fn();
  console.log(`✔ ${nome} (${((Date.now() - inicio) / 1000).toFixed(1)} s)`);
}

await etapa("lista os fundos da janela Alterar", async () => {
  const r = await listarFundos(acesso, { url, abrir });
  assert.equal(r.erro, undefined, r.erro?.mensagem);
  assert.deepEqual(r.fundos, ["FIDC ALFA MULTISSETORIAL", "FIDC BETA RECEBIVEIS", "FIDC BETA RECEBIVEIS II"]);
});

await etapa("duplicatas: calendário, INFO, paginação, PDF/A e XML", async () => {
  const r = await executarLote(
    { administradora: "azumi", fundo, tela: "duplicatas", janelas, documentos: ["123/1", "456", "999"] },
    acesso,
    { url, abrir },
  );
  mostrar("duplicatas", r);
  assert.equal(r.erro, undefined);
  assert.equal(r.fundoEscolhido, fundo);
  assert.ok(r.log.some((l) => l.includes('"INFO" fechada')), "a mensagem INFO devia ter sido fechada");
  assert.deepEqual(r.janelasConcluidas.map((j) => [j.janela.de, j.linhas, j.achados]), [
    ["2026-09-15", 2, 1],
    ["2026-09-16", 6, 1], // 6 linhas: precisa passar para a 2ª página
    ["2026-09-17", 0, 0],
  ]);
  const [a123, a456] = r.achados;
  assert.deepEqual(a123.documentos, ["123/1"]);
  assert.deepEqual(a123.arquivos.map((a) => a.nome), ["123_1_NFE-000123_2026-09-15.pdf"]);
  assert.ok(ehPdf(a123.arquivos[0].base64));
  assert.deepEqual(a456.documentos, ["456"]);
  assert.deepEqual(a456.arquivos.map((a) => a.tipo), ["pdf", "xml"]);
  assert.equal(a456.linha["Nº NFE"], "000456");
});

await etapa("termos: campos de digitar, menu com submenu, Emitente x Cedente", async () => {
  const r = await executarLote(
    {
      administradora: "planner",
      fundo,
      tela: "termos",
      janelas,
      cedentes: [
        { nome: "Alfa Comércio de Peças Ltda" },
        { nome: "Epsilon Distribuidora de Alimentos do Nordeste Ltda" },
        { nome: "Zeta Ltda" },
      ],
    },
    acesso,
    { url, abrir },
  );
  mostrar("termos", r);
  assert.equal(r.erro, undefined);
  assert.deepEqual(
    r.achados.map((a) => [a.cedente, a.criterio, a.arquivos.length]),
    [
      ["Alfa Comércio de Peças Ltda", "Nome igual", 1],
      ["Epsilon Distribuidora de Alimentos do Nordeste Ltda", "Nome parecido (conferir)", 1],
    ],
  );
  assert.ok(r.achados.every((a) => ehPdf(a.arquivos[0].base64)));
});

await etapa("resposta grande: o dia volta na rodada seguinte sem repetir arquivos", async () => {
  const pedido = { administradora: "azumi", fundo, tela: "duplicatas" as const, janelas, documentos: ["123", "555"] };
  const primeira = await executarLote(pedido, acesso, { url, abrir, limites: { bytesResposta: 1 } });
  mostrar("rodada 1", primeira);
  assert.equal(primeira.achados.length, 1);
  assert.equal(primeira.janelasConcluidas.length, 0, "o dia 15 não pode contar como concluído");
  const segunda = await executarLote({ ...pedido, ignorar: primeira.achados.map((a) => a.assinatura) }, acesso, { url, abrir });
  mostrar("rodada 2", segunda);
  assert.deepEqual(segunda.achados.map((a) => a.chavePortal), ["555"]);
  assert.equal(segunda.janelasConcluidas[0].janela.de, "2026-09-15");
});

await etapa("senha errada para na hora, com print", async () => {
  const r = await executarLote(
    { administradora: "azumi", fundo, tela: "duplicatas", janelas, documentos: ["1"] },
    { ...acesso, senha: "errada" },
    { url, abrir },
  );
  assert.equal(r.erro?.etapa, "login");
  assert.match(r.erro!.mensagem, /recusou o login/);
  assert.ok(r.erro?.print, "devia vir o print da tela");
});

await etapa("fundo inexistente avisa com mensagem clara", async () => {
  const r = await executarLote(
    { administradora: "azumi", fundo: "FIDC GAMA", tela: "duplicatas", janelas, documentos: ["1"] },
    acesso,
    { url, abrir },
  );
  assert.equal(r.erro?.etapa, "fundo");
  assert.match(r.erro!.mensagem, /Não encontrei o fundo "FIDC GAMA"/);
});

console.log("\nPortal simulado: tudo certo.");
