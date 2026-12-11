import assert from "node:assert/strict";
import { test } from "node:test";

import { dataConfere, dividirPeriodo, formatarData, rotulo, valorDaData } from "../lib/crdc/periodos.ts";

test("datas com hora, como a CRDC mostra: o 'até' vai até 23:59:59", () => {
  assert.equal(valorDaData("2026-09-15", "de", "05/05/2026 00:00:00"), "15/09/2026 00:00:00");
  assert.equal(valorDaData("2026-09-15", "ate", "08/05/2026 23:59:59"), "15/09/2026 23:59:59");
  assert.equal(valorDaData("2026-09-15", "ate", "08/05/2026 10:00"), "15/09/2026 23:59");
  assert.equal(valorDaData("2026-09-15", "ate", "08/05/2026"), "15/09/2026");
  assert.equal(valorDaData("2026-09-15", "ate", ""), "15/09/2026 23:59:59");
});

test("confere o campo: data certa e, se tiver hora, a hora certa", () => {
  assert.ok(dataConfere("15/09/2026 23:59:59", "2026-09-15", "ate"));
  assert.ok(dataConfere("15/09/2026", "2026-09-15", "ate"));
  assert.ok(dataConfere("15/09/2026 00:00", "2026-09-15", "de"));
  assert.ok(!dataConfere("15/09/2026 00:00:00", "2026-09-15", "ate"), "o último dia ficaria de fora");
  assert.ok(!dataConfere("16/09/2026 23:59:59", "2026-09-15", "ate"));
});

test("um dia de cada vez, como é feito à mão", () => {
  assert.deepEqual(dividirPeriodo("2026-09-15", "2026-09-17"), [
    { de: "2026-09-15", ate: "2026-09-15" },
    { de: "2026-09-16", ate: "2026-09-16" },
    { de: "2026-09-17", ate: "2026-09-17" },
  ]);
});

test("janelas de até 30 dias atravessando o mês", () => {
  const janelas = dividirPeriodo("2026-09-15", "2026-11-20", 30);
  assert.deepEqual(janelas, [
    { de: "2026-09-15", ate: "2026-10-14" },
    { de: "2026-10-15", ate: "2026-11-13" },
    { de: "2026-11-14", ate: "2026-11-20" },
  ]);
});

test("horário de verão e virada de ano não pulam dias", () => {
  const janelas = dividirPeriodo("2026-12-30", "2027-01-02");
  assert.equal(janelas.length, 4);
  assert.equal(janelas[2].de, "2027-01-01");
});

test("erros de período em português", () => {
  assert.throws(() => dividirPeriodo("2026-09-20", "2026-09-10"), /anterior/);
  assert.throws(() => dividirPeriodo("2026-09-10", "2026-09-20", 31), /entre 1 e 30/);
  assert.throws(() => dividirPeriodo("2026-02-30", "2026-03-01"), /inválida/);
  assert.throws(() => dividirPeriodo("2024-01-01", "2026-01-01"), /no máximo/);
});

test("formatos de data", () => {
  assert.equal(formatarData("2026-09-05"), "05/09/2026");
  assert.equal(formatarData("2026-09-05", "dd/MM/yyyy 00:00"), "05/09/2026 00:00");
  assert.equal(rotulo({ de: "2026-09-15", ate: "2026-09-15" }), "15/09/2026");
  assert.equal(rotulo({ de: "2026-09-15", ate: "2026-09-20" }), "15/09/2026 a 20/09/2026");
});
