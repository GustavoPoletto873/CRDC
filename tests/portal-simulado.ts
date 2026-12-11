// Teste de ponta a ponta contra um portal simulado (tests/portal-simulado/index.html), servido
// por HTTPS e exigindo certificado de cliente, como a CRDC. Não testa a CRDC de verdade: confere
// que o fluxo (certificado, troca de fundo pela tabela, INFO, menus, filtros com hora, calendário,
// paginação, downloads, botões proibidos, retomada, ida para a instalação do Web PKI) funciona do
// começo ao fim.
// Rodar: npm run test:portal   (use CHROMIUM_PATH se o Chromium do Playwright não estiver instalado)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import type { TLSSocket } from "node:tls";

import { chromium } from "playwright-core";

import { lerCertificado, type Acesso } from "../lib/crdc/certificado.ts";
import { executarLote, listarFundos, type OpcoesLote } from "../lib/crdc/lote.ts";
import { dividirPeriodo } from "../lib/crdc/periodos.ts";
import type { PedidoLote, RespostaLote } from "../lib/crdc/tipos.ts";
import { gerarCertificados } from "./certificados-de-teste.ts";

const certs = gerarCertificados();
const html = readFileSync("tests/portal-simulado/index.html");
const recusados: string[] = [];
const servidor = createServer(
  { key: certs.servidor.key, cert: certs.servidor.cert, ca: [certs.ac], requestCert: true, rejectUnauthorized: false },
  (pedido, resposta) => {
    const tls = pedido.socket as TLSSocket;
    if (!tls.authorized) {
      recusados.push(String(tls.authorizationError ?? "sem certificado"));
      resposta.writeHead(403, { "content-type": "text/html; charset=utf-8" });
      resposta.end("<html><body><h1>Acesso negado</h1><p>Verifique se o certificado digital está instalado neste computador.</p></body></html>");
      return;
    }
    resposta.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    resposta.end(html);
  },
);
await new Promise<void>((pronto) => servidor.listen(0, pronto));
const porta = (servidor.address() as AddressInfo).port;

const opcoes: OpcoesLote = {
  url: `https://localhost:${porta}/portal/comum/consulta/operacao/operacoes.jsf`,
  abrir: () =>
    chromium.launch({
      headless: process.env.CRDC_NAVEGADOR_VISIVEL !== "1",
      executablePath: process.env.CHROMIUM_PATH || undefined,
    }),
  aceitarCertificadoDoServidor: true, // o servidor local usa uma AC de teste
};
const acesso: Acesso = { nome: "Teste", certificado: lerCertificado(certs.cliente, certs.senha) };
const janelas = dividirPeriodo("2026-09-15", "2026-09-17");
const fundo = "FIDC BETA RECEBIVEIS"; // existe também "FIDC BETA RECEBIVEIS II"
const BETA = "FIDC BETA RECEBIVEIS — 22.222.222/0001-22 — FUNDO";
const duplicatas = (extra: Partial<PedidoLote> = {}): PedidoLote => ({
  administradora: "azumi", fundo, tela: "duplicatas", janelas, documentos: ["123/1", "456", "999"], ...extra,
});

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

try {
  await etapa("lista os fundos da janela Alterar (com paginação)", async () => {
    const r = await listarFundos(acesso, opcoes);
    assert.equal(r.erro, undefined, r.erro?.mensagem);
    assert.match(r.certificado ?? "", /USUARIO FICTICIO/);
    assert.equal(r.fundos.length, 13);
    assert.ok(r.fundos.includes(BETA));
    assert.ok(r.fundos.includes("FIDC DELTA CREDITO — 55.555.555/0001-55 — FUNDO"), "a 2ª página também entra");
  });

  await etapa("duplicatas: certificado, filtro por nome, INFO, painel FILTROS, hora do 'até', paginação, PDF/A e XML", async () => {
    const r = await executarLote(duplicatas(), acesso, opcoes);
    mostrar("duplicatas", r);
    assert.equal(r.erro, undefined);
    assert.equal(r.fundoEscolhido, BETA);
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

  await etapa("termos: FORMALIZAÇÃO no menu de cima, campos de digitar, sem clicar em ASSINAR", async () => {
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
      opcoes,
    );
    mostrar("termos", r);
    assert.equal(r.erro, undefined);
    assert.deepEqual(
      r.achados.map((a) => [a.cedente, a.criterio, a.arquivos.length, a.linha["Nº Termo"]]),
      [
        ["Alfa Comércio de Peças Ltda", "Nome igual", 1, "T-1"],
        ["Epsilon Distribuidora de Alimentos do Nordeste Ltda", "Nome parecido (conferir)", 1, "T-3"],
      ],
    );
    assert.ok(r.achados.every((a) => ehPdf(a.arquivos[0].base64)));
    assert.ok(r.log.some((l) => l.includes("não cliquei")), "devia ter pulado o botão Assinar PDF/A");
  });

  await etapa("resposta grande: o dia volta na rodada seguinte sem repetir arquivos", async () => {
    const pedido = duplicatas({ documentos: ["123", "555"] });
    const primeira = await executarLote(pedido, acesso, { ...opcoes, limites: { bytesResposta: 1 } });
    mostrar("rodada 1", primeira);
    assert.equal(primeira.achados.length, 1);
    assert.equal(primeira.janelasConcluidas.length, 0, "o dia 15 não pode contar como concluído");
    const segunda = await executarLote({ ...pedido, ignorar: primeira.achados.map((a) => a.assinatura) }, acesso, opcoes);
    mostrar("rodada 2", segunda);
    assert.deepEqual(segunda.achados.map((a) => a.chavePortal), ["555"]);
    assert.equal(segunda.janelasConcluidas[0].janela.de, "2026-09-15");

    // O 2º arquivo só descobre que não cabe depois de baixado (um termo real tem uns 2 MB): fica para a próxima rodada.
    const umSo = primeira.achados[0].arquivos.reduce((soma, a) => soma + a.base64.length, 0);
    const apertada = await executarLote(pedido, acesso, { ...opcoes, limites: { bytesResposta: umSo + 1 } });
    mostrar("resposta apertada", apertada);
    assert.equal(apertada.achados.length, 1, "o segundo arquivo não cabia e devia ficar para a próxima rodada");
    assert.equal(apertada.janelasConcluidas.length, 0);
  });

  await etapa("só o CNPJ: lê as duas páginas e volta à primeira para clicar", async () => {
    const r = await executarLote(duplicatas({ fundo: "22222222000122", janelas: janelas.slice(0, 1) }), acesso, opcoes);
    assert.equal(r.erro, undefined, r.erro?.mensagem);
    assert.equal(r.fundoEscolhido, BETA);
    assert.equal(r.janelasConcluidas[0].achados, 1);
  });

  await etapa("nome repetido: pede o CNPJ; com o CNPJ, escolhe a linha certa na 2ª página", async () => {
    const repetido = await executarLote(duplicatas({ fundo: "FIDC DELTA CREDITO" }), acesso, opcoes);
    assert.equal(repetido.erro?.etapa, "fundo");
    assert.match(repetido.erro!.mensagem, /aparece mais de uma vez/);
    const certo = await executarLote(
      duplicatas({ fundo: "FIDC DELTA CREDITO — 55.555.555/0001-55 — FUNDO", janelas: janelas.slice(0, 1) }),
      acesso,
      opcoes,
    );
    assert.equal(certo.erro, undefined, certo.erro?.mensagem);
    assert.equal(certo.fundoEscolhido, "FIDC DELTA CREDITO — 55.555.555/0001-55 — FUNDO");
    assert.equal(certo.janelasConcluidas[0].linhas, 0, "este fundo não tem duplicatas no portal simulado");
  });

  await etapa("certificado de outra AC: o portal recusa e o app avisa, com print", async () => {
    const intruso: Acesso = { nome: "Teste", certificado: lerCertificado(certs.intruso, certs.senha) };
    const r = await executarLote(duplicatas(), intruso, opcoes);
    assert.equal(r.erro?.etapa, "login");
    assert.match(r.erro!.mensagem, /recusou o certificado de INTRUSO FICTICIO/);
    assert.ok(r.erro?.print, "devia vir o print da tela");
    assert.ok(recusados.length > 0, "o servidor devia ter recusado o certificado");
  });

  await etapa("sem certificado configurado: para antes de abrir o navegador", async () => {
    let abriu = false;
    const r = await executarLote(duplicatas(), { nome: "Teste", problema: "Falta o certificado da CRDC." }, {
      ...opcoes,
      abrir: async () => {
        abriu = true;
        throw new Error("não devia abrir");
      },
    });
    assert.equal(r.erro?.etapa, "login");
    assert.equal(abriu, false);
  });

  await etapa("fundo inexistente avisa com mensagem clara", async () => {
    const r = await executarLote(duplicatas({ fundo: "FIDC GAMA" }), acesso, opcoes);
    assert.equal(r.erro?.etapa, "fundo");
    assert.match(r.erro!.mensagem, /Não encontrei o fundo "FIDC GAMA"/);
  });

  console.log("\nPortal simulado: tudo certo.");
} finally {
  servidor.closeAllConnections();
  servidor.close();
}
