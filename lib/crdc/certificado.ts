// Acesso à CRDC por certificado digital A1 (.pfx / .p12). Só roda no servidor.
//
// O certificado da CRDC costuma vir num formato antigo (RC2 de 40 bits) que o Node 24 não abre
// sozinho. Por isso o arquivo é aberto com o node-forge e entregue ao Playwright em PEM
// (certificado + chave), que o Node aceita sem problema.
//
// Variáveis (na Vercel: Settings > Environment Variables):
//   CRDC_CERTIFICADO_PFX    conteúdo do .pfx/.p12 em base64   (ou CRDC_CERTIFICADO_ARQUIVO: caminho do arquivo, no computador)
//   CRDC_CERTIFICADO_SENHA  senha do certificado
// Se um dia cada administradora tiver o seu, use CRDC_AZUMI_CERTIFICADO_PFX / _SENHA (idem PLANNER).
import { X509Certificate, createPrivateKey } from "node:crypto";
import { readFileSync } from "node:fs";

import forge from "node-forge";

import { ADMINISTRADORAS, type Administradora } from "./acesso.ts";

export interface CertificadoCliente {
  cert: string; // PEM: o certificado do titular primeiro, depois a cadeia
  key: string; // PEM da chave privada
  titular: string;
  emissor: string;
  validoDe: string; // ISO
  validoAte: string; // ISO
}

export interface Acesso {
  nome: string; // "Azumi" ou "Planner"
  certificado?: CertificadoCliente;
  problema?: string; // o que impede de entrar (falta variável, senha errada, vencido...)
}

export class ErroCertificado extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroCertificado";
  }
}

function nomeDoCampo(dn: string, campo: string): string {
  const linha = dn.split("\n").find((l) => l.startsWith(`${campo}=`));
  return linha ? linha.slice(campo.length + 1) : "";
}

function derParaPem(der: string, tipo: string): string {
  return forge.pem.encode({ type: tipo, body: der }, { maxline: 64 });
}

/** Abre o .pfx/.p12 e devolve certificado e chave em PEM. Lança ErroCertificado com mensagem em português. */
export function lerCertificado(pfx: Buffer, senha: string): CertificadoCliente {
  let asn1: forge.asn1.Asn1;
  try {
    asn1 = forge.asn1.fromDer(forge.util.createBuffer(pfx.toString("binary")));
  } catch {
    throw new ErroCertificado("O arquivo informado não é um certificado .pfx/.p12 válido.");
  }
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, senha);
  } catch (e) {
    const texto = e instanceof Error ? e.message : String(e);
    if (/not a pkcs#?12|unknown|unsupported|version/i.test(texto) && !/mac|password/i.test(texto)) {
      throw new ErroCertificado(`O arquivo do certificado não pôde ser aberto (${texto.split("\n")[0]}).`);
    }
    throw new ErroCertificado("A senha do certificado não abre o arquivo. Confira CRDC_CERTIFICADO_SENHA.");
  }

  const chaves = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ];
  const certificados = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
  if (!chaves.length) throw new ErroCertificado("O arquivo do certificado não tem a chave privada.");
  if (!certificados.length) throw new ErroCertificado("O arquivo do certificado não tem o certificado.");

  const bolsaChave = chaves[0];
  const key = bolsaChave.key
    ? forge.pki.privateKeyToPem(bolsaChave.key)
    : derParaPem(forge.asn1.toDer(bolsaChave.asn1!).getBytes(), "PRIVATE KEY");
  const pems = certificados.map((bolsa) =>
    derParaPem(
      forge.asn1.toDer(bolsa.cert ? forge.pki.certificateToAsn1(bolsa.cert) : bolsa.asn1!).getBytes(),
      "CERTIFICATE",
    ),
  );

  // O certificado do titular é o que combina com a chave; os outros são a cadeia.
  const chavePrivada = createPrivateKey(key);
  const x509 = pems.map((pem) => new X509Certificate(pem));
  const indice = x509.findIndex((c) => c.checkPrivateKey(chavePrivada));
  if (indice < 0) throw new ErroCertificado("A chave do arquivo não combina com nenhum certificado dele.");
  const titular = x509[indice];
  const cadeia = pems.filter((_, i) => i !== indice);

  return {
    cert: [pems[indice], ...cadeia].join(""),
    key,
    titular: nomeDoCampo(titular.subject, "CN") || titular.subject.replace(/\n/g, ", "),
    emissor: nomeDoCampo(titular.issuer, "CN") || titular.issuer.replace(/\n/g, ", "),
    validoDe: new Date(titular.validFrom).toISOString(),
    validoAte: new Date(titular.validTo).toISOString(),
  };
}

function dataBr(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

/** Problema de validade (vencido ou ainda não vale), ou "" se estiver dentro do prazo. */
export function problemaDeValidade(c: CertificadoCliente, agora = new Date()): string {
  if (agora < new Date(c.validoDe)) return `O certificado de ${c.titular} só vale a partir de ${dataBr(c.validoDe)}.`;
  if (agora > new Date(c.validoAte)) return `O certificado de ${c.titular} venceu em ${dataBr(c.validoAte)}.`;
  return "";
}

export function descreverCertificado(c: CertificadoCliente): string {
  return `${c.titular} (emitido por ${c.emissor}, válido até ${dataBr(c.validoAte)})`;
}

function variavel(administradora: Administradora, nome: string): string {
  const propria = process.env[`CRDC_${administradora.toUpperCase()}_CERTIFICADO_${nome}`];
  return (propria ?? process.env[`CRDC_CERTIFICADO_${nome}`] ?? "").trim();
}

const guardados = new Map<string, CertificadoCliente>();

/** Certificado da administradora, a partir das variáveis do app. Nunca lança: o problema vai em `problema`. */
export function acessoDa(administradora: Administradora): Acesso {
  const nome = ADMINISTRADORAS[administradora];
  const base64 = variavel(administradora, "PFX").replace(/\s+/g, "");
  const arquivo = variavel(administradora, "ARQUIVO");
  const senha = variavel(administradora, "SENHA");
  if (!base64 && !arquivo) {
    return { nome, problema: "Falta o certificado da CRDC nas variáveis do app (CRDC_CERTIFICADO_PFX e CRDC_CERTIFICADO_SENHA)." };
  }
  const chave = `${administradora}|${base64.length}|${base64.slice(-32)}|${arquivo}|${senha.length}`;
  let certificado = guardados.get(chave);
  if (!certificado) {
    try {
      let pfx: Buffer;
      if (base64) {
        pfx = Buffer.from(base64, "base64");
        if (!pfx.length) throw new ErroCertificado("CRDC_CERTIFICADO_PFX não está em base64.");
      } else {
        try {
          pfx = readFileSync(arquivo);
        } catch {
          throw new ErroCertificado(`Não consegui ler o arquivo do certificado (CRDC_CERTIFICADO_ARQUIVO).`);
        }
      }
      try {
        certificado = lerCertificado(pfx, senha);
      } catch (e) {
        // Tamanhos ajudam a ver se a variável chegou cortada (não revelam nada do certificado).
        if (e instanceof ErroCertificado && base64) {
          throw new ErroCertificado(`${e.message} (CRDC_CERTIFICADO_PFX: ${base64.length} caracteres, ${pfx.length} bytes)`);
        }
        throw e;
      }
      guardados.set(chave, certificado);
    } catch (e) {
      return { nome, problema: e instanceof ErroCertificado ? e.message : "Não consegui abrir o certificado da CRDC." };
    }
  }
  const validade = problemaDeValidade(certificado);
  return validade ? { nome, certificado, problema: validade } : { nome, certificado };
}
