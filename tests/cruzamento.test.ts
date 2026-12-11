import assert from "node:assert/strict";
import { test } from "node:test";

import { chaveDocumento, documentoNoTexto, IndiceCedentes, IndiceDocumentos, nomeEmpresa } from "../lib/crdc/cruzamento.ts";
import { opcoesParecidas } from "../lib/crdc/texto.ts";

test("chaveDocumento: só dígitos, sem zeros à esquerda e sem parcela", () => {
  assert.equal(chaveDocumento("000123456"), "123456");
  assert.equal(chaveDocumento(123456), "123456");
  assert.equal(chaveDocumento("123456/1"), "123456");
  assert.equal(chaveDocumento("123456-01"), "123456");
  assert.equal(chaveDocumento("000.123.456"), "123456");
  assert.equal(chaveDocumento("NF 7890"), "7890");
  assert.equal(chaveDocumento(""), "");
});

test("IndiceDocumentos cruza NU_DOCUMENTO com Nº NFE", () => {
  const indice = new IndiceDocumentos(["123/1", "123/2", "000456", "789"]);
  assert.deepEqual(indice.procurar("000123"), ["123/1", "123/2"]);
  assert.deepEqual(indice.procurar("456"), ["000456"]);
  assert.deepEqual(indice.procurar("999"), []);
  indice.remover("123");
  assert.deepEqual(indice.procurar("123"), []);
  assert.equal(indice.vazio, false);
});

test("nomeEmpresa tira acento, pontuação, CNPJ e sufixos", () => {
  assert.equal(nomeEmpresa("Alfa Comércio de Peças Ltda."), "ALFA COMERCIO DE PECAS");
  assert.equal(nomeEmpresa("GAMA INDÚSTRIA S/A"), "GAMA INDUSTRIA");
  assert.equal(nomeEmpresa("Gama Indústria S.A."), "GAMA INDUSTRIA");
  assert.equal(nomeEmpresa("00.000.000/0001-91 - DELTA SERVICOS LTDA ME"), "DELTA SERVICOS");
});

test("documentoNoTexto acha CNPJ formatado ou não", () => {
  assert.equal(documentoNoTexto("DELTA LTDA - 00.000.000/0001-91"), "191");
  assert.equal(documentoNoTexto("12345678000190"), "12345678000190");
  assert.equal(documentoNoTexto("sem documento"), "");
});

test("IndiceCedentes: por CNPJ, por nome igual e por nome cortado", () => {
  const indice = new IndiceCedentes([
    { nome: "Alfa Comércio de Peças Ltda" },
    { nome: "Delta Serviços", documento: "12.345.678/0001-90" },
    { nome: "Epsilon Distribuidora de Alimentos do Nordeste Ltda" },
  ]);
  assert.deepEqual(indice.procurar("ALFA COMERCIO DE PECAS LTDA")?.criterio, "Nome igual");
  assert.deepEqual(indice.procurar("OUTRO NOME - 12.345.678/0001-90")?.cedente.nome, "Delta Serviços");
  const cortado = indice.procurar("EPSILON DISTRIBUIDORA DE ALIM...");
  assert.equal(cortado?.criterio, "Nome parecido (conferir)");
  assert.equal(indice.procurar("ZETA LTDA"), null);
});

test("IndiceCedentes não aceita nome curto parecido", () => {
  const indice = new IndiceCedentes([{ nome: "ABC" }]);
  assert.equal(indice.procurar("ABC COMERCIO"), null);
});

test("opcoesParecidas prefere o nome igual e aponta ambiguidade", () => {
  const fundos = ["FIDC ALFA", "FIDC ALFA II", "FIDC BETA"];
  assert.deepEqual(opcoesParecidas(fundos, "fidc alfa"), { indices: [0], exato: true });
  assert.deepEqual(opcoesParecidas(fundos, "beta"), { indices: [2], exato: false });
  assert.deepEqual(opcoesParecidas(fundos, "alfa i"), { indices: [1], exato: false });
  assert.deepEqual(opcoesParecidas(fundos, "FIDC"), { indices: [0, 1, 2], exato: false });
});
