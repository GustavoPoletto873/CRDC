import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { X509Certificate, createPrivateKey } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { acessoDa, lerCertificado, problemaDeValidade } from "../lib/crdc/certificado.ts";
import { gerarCertificados, pem } from "./certificados-de-teste.ts";

const certs = gerarCertificados();

test("abre o .p12 e separa certificado do titular, cadeia e chave", () => {
  const c = lerCertificado(certs.cliente, certs.senha);
  assert.equal(c.titular, "USUARIO FICTICIO:00000000000");
  assert.equal(c.emissor, "AC TESTE FICTICIA");
  const [titular, ...cadeia] = c.cert.split(/(?=-----BEGIN CERTIFICATE-----)/);
  assert.equal(cadeia.length, 1, "a AC vem junto, depois do titular");
  assert.ok(new X509Certificate(titular).checkPrivateKey(createPrivateKey(c.key)));
  assert.equal(problemaDeValidade(c), "");
});

test("senha errada e arquivo que não é certificado dão mensagens claras", () => {
  assert.throws(() => lerCertificado(certs.cliente, "errada"), /senha do certificado não abre/);
  assert.throws(() => lerCertificado(Buffer.from("isto não é um pfx"), "x"), /não é um certificado/);
});

test("certificado vencido é avisado antes de abrir o navegador", () => {
  const c = lerCertificado(certs.vencido, certs.senha);
  assert.match(problemaDeValidade(c), /venceu em \d{2}\/\d{2}\/\d{4}/);
});

test("formato antigo (RC2 de 40 bits, como o da CRDC), que o Node 24 sozinho não abre", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "crdc-cert-"));
  try {
    const cliente = pem(certs.emitidos.cliente);
    writeFileSync(join(pasta, "chave.pem"), cliente.key);
    writeFileSync(join(pasta, "cert.pem"), cliente.cert);
    writeFileSync(join(pasta, "ac.pem"), certs.ac);
    const saida = join(pasta, "antigo.p12");
    const r = spawnSync(
      "openssl",
      ["pkcs12", "-export", "-legacy", "-inkey", "chave.pem", "-in", "cert.pem", "-certfile", "ac.pem",
        "-passout", `pass:${certs.senha}`, "-out", saida],
      { cwd: pasta, encoding: "utf8" },
    );
    if (r.error || r.status !== 0) return t.skip("openssl com -legacy não disponível neste computador");
    const c = lerCertificado(readFileSync(saida), certs.senha);
    assert.equal(c.titular, "USUARIO FICTICIO:00000000000");
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test("variáveis do app: base64, senha, falta e certificado próprio por administradora", () => {
  const antes = { ...process.env };
  try {
    for (const k of Object.keys(process.env)) if (k.includes("CERTIFICADO")) delete process.env[k];
    assert.match(acessoDa("azumi").problema ?? "", /Falta o certificado/);

    process.env.CRDC_CERTIFICADO_PFX = certs.cliente.toString("base64").replace(/(.{76})/g, "$1\n");
    process.env.CRDC_CERTIFICADO_SENHA = certs.senha;
    const azumi = acessoDa("azumi");
    assert.equal(azumi.problema, undefined);
    assert.equal(azumi.nome, "Azumi");
    assert.equal(azumi.certificado?.titular, "USUARIO FICTICIO:00000000000");

    process.env.CRDC_PLANNER_CERTIFICADO_PFX = certs.vencido.toString("base64");
    assert.match(acessoDa("planner").problema ?? "", /venceu/);

    process.env.CRDC_CERTIFICADO_SENHA = "errada";
    assert.match(acessoDa("azumi").problema ?? "", /senha do certificado/);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in antes)) delete process.env[k];
    Object.assign(process.env, antes);
  }
});
