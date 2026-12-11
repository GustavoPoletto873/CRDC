import assert from "node:assert/strict";
import { test } from "node:test";

import { montarAmostra } from "../lib/amostra.ts";

// Dados fictícios.
test("lê NU_DOCUMENTO, cedente e CNPJ mesmo com linhas antes do cabeçalho", () => {
  const linhas = [
    ["Amostra de lastro - FIDC Exemplo"],
    [],
    ["NU_DOCUMENTO", "Nome do Cedente", "CNPJ Cedente", "Valor"],
    [123456, "Alfa Comércio Ltda", "00.000.000/0001-91", 100],
    ["123456", "Alfa Comércio Ltda", "00.000.000/0001-91", 100],
    ["000789/1", "Beta S/A", "", 50],
    ["SEM NUMERO", "Beta S/A", "", 50],
    ["", "", "", ""],
  ];
  const amostra = montarAmostra("amostra.xlsx", "Plan1", linhas);
  assert.ok(amostra);
  assert.deepEqual(amostra.documentos, ["123456", "000789/1"]);
  assert.deepEqual(amostra.cedentes, [{ nome: "Alfa Comércio Ltda", documento: "00.000.000/0001-91" }, { nome: "Beta S/A" }]);
  assert.equal(amostra.colunas.documento, "NU_DOCUMENTO");
  assert.equal(amostra.colunas.cedente, "Nome do Cedente");
  assert.equal(amostra.linhas, 4);
  assert.match(amostra.avisos.join(" "), /1 linha\(s\) com NU_DOCUMENTO sem número/);
});

test("aceita variações de nome de coluna", () => {
  const amostra = montarAmostra("a.csv", "a", [["Nº Documento", "NOME_CEDENTE"], ["10", "Gama"]]);
  assert.deepEqual(amostra?.documentos, ["10"]);
  assert.deepEqual(amostra?.cedentes, [{ nome: "Gama" }]);
});

test("sem as colunas esperadas devolve null", () => {
  assert.equal(montarAmostra("a.xlsx", "a", [["Coluna A", "Coluna B"], ["1", "2"]]), null);
});
