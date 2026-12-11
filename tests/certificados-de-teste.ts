// Certificados fictícios feitos na hora, só para os testes (nada é gravado no repositório).
// Uma "AC de teste" emite o certificado do servidor local e o do cliente; uma segunda AC
// emite um certificado que o servidor não aceita.
import { generateKeyPairSync, randomBytes } from "node:crypto";

import forge from "node-forge";

interface Emitido {
  cert: forge.pki.Certificate;
  key: forge.pki.rsa.PrivateKey;
}

function chaves() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return {
    privada: forge.pki.privateKeyFromPem(privateKey.export({ type: "pkcs1", format: "pem" }) as string) as forge.pki.rsa.PrivateKey,
    publica: forge.pki.publicKeyFromPem(publicKey.export({ type: "spki", format: "pem" }) as string),
  };
}

function emitir(nome: string, tipo: "ac" | "servidor" | "cliente", emissor?: Emitido, dias = { antes: 1, depois: 365 }): Emitido {
  const par = chaves();
  const cert = forge.pki.createCertificate();
  cert.publicKey = par.publica;
  cert.serialNumber = `01${randomBytes(8).toString("hex")}`;
  cert.validity.notBefore = new Date(Date.now() - dias.antes * 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + dias.depois * 86_400_000);
  const sujeito = [
    { name: "commonName", value: nome },
    { name: "organizationName", value: "Teste ficticio" },
  ];
  cert.setSubject(sujeito);
  cert.setIssuer(emissor ? emissor.cert.subject.attributes : sujeito);
  const extensoes: object[] = [{ name: "basicConstraints", cA: tipo === "ac" }];
  if (tipo === "ac") extensoes.push({ name: "keyUsage", keyCertSign: true, cRLSign: true, digitalSignature: true });
  else {
    extensoes.push(
      { name: "keyUsage", digitalSignature: true, keyEncipherment: true },
      { name: "extKeyUsage", serverAuth: tipo === "servidor", clientAuth: tipo === "cliente" },
    );
  }
  if (tipo === "servidor") {
    extensoes.push({ name: "subjectAltName", altNames: [{ type: 2, value: "localhost" }, { type: 7, ip: "127.0.0.1" }] });
  }
  cert.setExtensions(extensoes);
  cert.sign(emissor ? emissor.key : par.privada, forge.md.sha256.create());
  return { cert, key: par.privada };
}

export function pem(emitido: Emitido) {
  return { cert: forge.pki.certificateToPem(emitido.cert), key: forge.pki.privateKeyToPem(emitido.key) };
}

/** .p12 feito pelo node-forge (chave em 3DES). */
export function pfx(emitido: Emitido, cadeia: Emitido[], senha: string): Buffer {
  const asn1 = forge.pkcs12.toPkcs12Asn1(emitido.key, [emitido.cert, ...cadeia.map((c) => c.cert)], senha, {
    algorithm: "3des",
  });
  return Buffer.from(forge.asn1.toDer(asn1).getBytes(), "binary");
}

export function gerarCertificados() {
  const ac = emitir("AC TESTE FICTICIA", "ac");
  const outraAc = emitir("OUTRA AC FICTICIA", "ac");
  const servidor = emitir("localhost", "servidor", ac);
  const cliente = emitir("USUARIO FICTICIO:00000000000", "cliente", ac);
  const intruso = emitir("INTRUSO FICTICIO", "cliente", outraAc);
  const vencido = emitir("VENCIDO FICTICIO", "cliente", ac, { antes: 400, depois: -30 });
  const senha = "senha-de-teste";
  return {
    ac: pem(ac).cert,
    servidor: pem(servidor),
    senha,
    emitidos: { ac, cliente, intruso, vencido },
    cliente: pfx(cliente, [ac], senha),
    intruso: pfx(intruso, [outraAc], senha),
    vencido: pfx(vencido, [ac], senha),
  };
}
