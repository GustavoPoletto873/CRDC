import assert from "node:assert/strict";
import { test } from "node:test";

import { entidadesDaTabela, escolherEntidade, nomeProcurado, rotuloEntidade, type Entidade } from "../lib/crdc/fundos.ts";

const LISTA: Entidade[] = [
  { nome: "FIDC BETA RECEBIVEIS", documento: "22.222.222/0001-22", tipo: "FUNDO" },
  { nome: "FIDC BETA RECEBIVEIS II", documento: "33.333.333/0001-33", tipo: "FUNDO" },
  { nome: "FIDC DELTA CREDITO", documento: "44.444.444/0001-44", tipo: "FUNDO" },
  { nome: "FIDC DELTA CREDITO", documento: "55.555.555/0001-55", tipo: "FUNDO" },
  { nome: "FIDC OMEGA", documento: "66.666.666/0001-66", tipo: "AGENTE FINANCEIRO" },
  { nome: "FIDC OMEGA", documento: "66.666.666/0001-66", tipo: "CEDENTE" },
];

const escolher = (texto: string) => {
  const r = escolherEntidade(LISTA, texto);
  return "indice" in r ? rotuloEntidade(LISTA[r.indice]) : r.erro;
};

test("nome igual ganha de nome parecido (BETA x BETA II)", () => {
  assert.equal(escolher("fidc beta recebíveis"), "FIDC BETA RECEBIVEIS — 22.222.222/0001-22 — FUNDO");
});

test("linha da lista, CNPJ com ou sem pontuação", () => {
  assert.equal(escolher("FIDC DELTA CREDITO — 55.555.555/0001-55 — FUNDO"), "FIDC DELTA CREDITO — 55.555.555/0001-55 — FUNDO");
  assert.equal(escolher("44444444000144"), "FIDC DELTA CREDITO — 44.444.444/0001-44 — FUNDO");
  assert.equal(escolher("FIDC DELTA 44.444.444/0001-44"), "FIDC DELTA CREDITO — 44.444.444/0001-44 — FUNDO");
});

test("nome repetido com CNPJ diferente pede para escolher", () => {
  assert.match(escolher("FIDC DELTA CREDITO"), /aparece mais de uma vez.*44\.444.*55\.555/);
});

test("mesmo CNPJ com tipos diferentes: o tipo escrito decide", () => {
  assert.match(escolher("FIDC OMEGA"), /aparece mais de uma vez/);
  assert.equal(escolher("FIDC OMEGA — 66.666.666/0001-66 — CEDENTE"), "FIDC OMEGA — 66.666.666/0001-66 — CEDENTE");
  assert.equal(escolher("FIDC OMEGA cedente"), "FIDC OMEGA — 66.666.666/0001-66 — CEDENTE");
});

test("pedaço de nome que bate com vários, ou com nenhum", () => {
  assert.match(escolher("FIDC"), /Mais de um fundo contém/);
  assert.match(escolher("FIDC GAMA"), /Não encontrei o fundo "FIDC GAMA"/);
  const r = escolherEntidade(LISTA, "FIDC GAMA");
  assert.ok("erro" in r && r.naoAchou);
});

test("nome para o campo NOME da janela, sem CNPJ e sem tipo", () => {
  assert.equal(nomeProcurado("FIDC DELTA CREDITO — 55.555.555/0001-55 — FUNDO"), "FIDC DELTA CREDITO");
  assert.equal(nomeProcurado("FIDC DELTA 44.444.444/0001-44"), "FIDC DELTA");
  assert.equal(nomeProcurado("44444444000144"), "");
});

test("lê a tabela NOME | CPF/CNPJ | TIPO, linha a linha", () => {
  const entidades = entidadesDaTabela(["NOME", "CPF/CNPJ", "TIPO", ""], [
    ["FIDC BETA RECEBIVEIS", "22.222.222/0001-22", "FUNDO", "ALTERAR"],
    ["", "", "", ""],
  ]);
  assert.deepEqual(entidades, [
    { nome: "FIDC BETA RECEBIVEIS", documento: "22.222.222/0001-22", tipo: "FUNDO" },
    { nome: "", documento: "", tipo: "" },
  ]);
});
