// Uma rodada de busca: entra no portal, escolhe o fundo, abre a tela e percorre os dias
// enquanto houver tempo. O que faltar volta para a tela pedir na rodada seguinte.
// Isso existe porque uma função da Vercel tem tempo limitado (300 s) e resposta de até 4,5 MB.
import { createHash } from "node:crypto";
import type { Browser, BrowserContext, BrowserContextOptions } from "playwright-core";

import { descreverCertificado, type Acesso } from "./certificado.ts";
import { IndiceCedentes, IndiceDocumentos } from "./cruzamento.ts";
import { rotuloEntidade } from "./fundos.ts";
import { abrirNavegador } from "./navegador.ts";
import { rotulo } from "./periodos.ts";
import { ErroPortal, PortalCRDC, type LinhaPortal } from "./portal.ts";
import * as S from "./seletores.ts";
import { nomeDeArquivo } from "./texto.ts";
import type { Achado, ArquivoBaixado, ErroLote, PedidoLote, RespostaLote, ResultadoJanela } from "./tipos.ts";

export interface Limites {
  /** Depois disso não começa um dia novo. */
  novoDiaAteMs: number;
  /** Depois disso não baixa mais nada (o dia volta na próxima rodada). */
  downloadsAteMs: number;
  /**
   * Tamanho máximo dos arquivos numa resposta (base64). A Vercel corta em 4,5 MB.
   * Um arquivo sozinho sempre vai, mesmo maior que isso; dois só vão juntos se couberem.
   */
  bytesResposta: number;
}

export const LIMITES_VERCEL: Limites = {
  novoDiaAteMs: 200_000,
  downloadsAteMs: 260_000,
  bytesResposta: 3_300_000,
};

export interface OpcoesLote {
  url?: string;
  limites?: Partial<Limites>;
  abrir?: () => Promise<Browser>;
  /** Só para testes com servidor local (certificado do servidor feito na hora). */
  aceitarCertificadoDoServidor?: boolean;
}

/** Contexto do navegador com o certificado da CRDC: o Playwright o apresenta na conexão com o portal. */
export async function novoContexto(navegador: Browser, acesso: Acesso, url: string, opcoes: OpcoesLote): Promise<BrowserContext> {
  const configuracao: BrowserContextOptions = {
    acceptDownloads: true,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: opcoes.aceitarCertificadoDoServidor ?? false,
  };
  if (acesso.certificado && /^https:/i.test(url)) {
    configuracao.clientCertificates = [
      { origin: new URL(url).origin, cert: Buffer.from(acesso.certificado.cert), key: Buffer.from(acesso.certificado.key) },
    ];
  }
  const contexto = await navegador.newContext(configuracao);
  // Sem a extensão Web PKI, a CRDC manda para a página de instalação alguns segundos depois de abrir
  // cada tela. A resposta 204 faz o navegador desistir dessa ida e ficar na tela da CRDC.
  await contexto.route(S.SITE_WEB_PKI, (rota) =>
    rota.request().isNavigationRequest() ? rota.fulfill({ status: 204, body: "" }) : rota.abort(),
  );
  return contexto;
}

function assinatura(tela: string, linha: LinhaPortal): string {
  return createHash("sha1").update(`${tela}\u001f${linha.celulas.join("\u001f")}`).digest("hex").slice(0, 20);
}

/** Registra no log do servidor (Vercel > Logs) o erro completo, sem dados de certificado. */
function registrar(onde: string, e: unknown, erro: ErroLote): void {
  const detalhe = e instanceof Error ? (e.stack ?? e.message) : String(e);
  console.error(`[${onde}] etapa=${erro.etapa}: ${erro.mensagem}\n${detalhe.slice(0, 2000)}`);
}

function paraErroLote(e: unknown, etapa = "geral"): ErroLote {
  if (e instanceof ErroPortal) return { etapa: e.etapa, mensagem: e.message, print: e.print };
  const texto = e instanceof Error ? e.message : String(e);
  if (/timeout/i.test(texto)) {
    return { etapa, mensagem: "O portal demorou demais para responder. Tente de novo em alguns minutos." };
  }
  return { etapa, mensagem: `Erro inesperado: ${texto.split("\n")[0]}` };
}

function ehPdf(arquivo: ArquivoBaixado): boolean {
  return Buffer.from(arquivo.base64.slice(0, 8), "base64").toString("latin1").startsWith("%PDF");
}

export async function executarLote(pedido: PedidoLote, acesso: Acesso, opcoes: OpcoesLote = {}): Promise<RespostaLote> {
  const inicio = Date.now();
  const limites = { ...LIMITES_VERCEL, ...opcoes.limites };
  const resposta: RespostaLote = { janelasConcluidas: [], achados: [], log: [] };
  const log = (mensagem: string) => {
    const hora = new Date().toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" });
    resposta.log.push(`${hora}  ${mensagem}`);
  };
  const ignorar = new Set(pedido.ignorar ?? []);
  const documentos = new IndiceDocumentos(pedido.documentos ?? []);
  const cedentes = new IndiceCedentes(pedido.cedentes ?? []);
  const coluna = pedido.tela === "duplicatas" ? S.COLUNA_NFE : S.COLUNA_EMITENTE;
  let bytes = 0;

  if (acesso.problema || !acesso.certificado) {
    resposta.erro = { etapa: "login", mensagem: acesso.problema ?? "Falta o certificado da CRDC nas variáveis do app." };
    console.error(`[buscar] etapa=login: ${resposta.erro.mensagem}`);
    log(`Parou: ${resposta.erro.mensagem}`);
    return resposta;
  }
  log(`Certificado: ${descreverCertificado(acesso.certificado)}`);
  const url = opcoes.url ?? S.URL_PORTAL;

  let navegador: Browser | undefined;
  try {
    navegador = await (opcoes.abrir ?? abrirNavegador)();
    const contexto = await novoContexto(navegador, acesso, url, opcoes);
    const page = await contexto.newPage();
    page.setDefaultTimeout(S.TEMPO_PADRAO);
    const portal = new PortalCRDC(page, log);

    await portal.entrar(url, acesso);
    resposta.fundoEscolhido = await portal.escolherFundo(pedido.fundo);
    await portal.abrirTela(pedido.tela);

    let errosSeguidos = 0;
    for (const janela of pedido.janelas) {
      if (Date.now() - inicio > limites.novoDiaAteMs) {
        log("Tempo desta rodada acabando; os próximos dias vão na rodada seguinte");
        break;
      }
      if (pedido.tela === "duplicatas" && documentos.vazio) {
        log("Todos os documentos da amostra já foram encontrados");
        break;
      }
      const resultado: ResultadoJanela = { janela, linhas: 0, achados: 0 };
      const encontradosNoDia: string[] = [];
      let completo = true;
      try {
        log(`${rotulo(janela)}: filtrando`);
        await portal.filtrarPeriodo(janela.de, janela.ate);
        for await (const linha of portal.percorrerResultado(coluna)) {
          resultado.linhas++;
          const id = assinatura(pedido.tela, linha);
          if (ignorar.has(id)) continue;

          let achado: Achado | null = null;
          if (pedido.tela === "duplicatas") {
            const docs = documentos.procurar(linha.chave);
            if (docs.length) {
              achado = {
                tela: "duplicatas", janela, assinatura: id, chavePortal: linha.chave, documentos: docs,
                criterio: "NU_DOCUMENTO = Nº NFE", linha: linha.valores, arquivos: [], observacao: "",
              };
              encontradosNoDia.push(linha.chave);
            }
          } else {
            const c = cedentes.procurar(linha.chave);
            if (c) {
              achado = {
                tela: "termos", janela, assinatura: id, chavePortal: linha.chave, cedente: c.cedente.nome,
                criterio: c.criterio, linha: linha.valores, arquivos: [], observacao: "",
              };
            }
          }
          if (!achado) continue;

          if (Date.now() - inicio > limites.downloadsAteMs || bytes >= limites.bytesResposta) {
            completo = false; // este dia volta na próxima rodada, sem repetir o que já veio
            break;
          }
          const base =
            achado.tela === "duplicatas"
              ? nomeDeArquivo(`${achado.documentos![0]}_NFE-${linha.chave}_${janela.de}`)
              : nomeDeArquivo(`${janela.de}_${linha.chave}`);
          const avisos: string[] = [];
          const tentativas: Array<[RegExp, string]> =
            achado.tela === "duplicatas" ? [[S.LINK_PDF_A, "PDF/A"], [S.LINK_XML, "XML"]] : [[S.LINK_PDF_A, "PDF/A"]];
          for (const [padrao, nome] of tentativas) {
            try {
              const arquivo = await portal.baixar(linha, padrao, base);
              if (arquivo) {
                achado.arquivos.push(arquivo);
                if (nome === "PDF/A" && !ehPdf(arquivo)) avisos.push("o arquivo PDF/A não parece um PDF");
              } else if (nome === "PDF/A") {
                avisos.push("sem botão de PDF/A nesta linha");
              }
            } catch (e) {
              avisos.push(`${nome}: ${paraErroLote(e, "download").mensagem}`);
            }
          }
          // Um termo de formalização tem uns 2 MB: o que não couber nesta resposta vai na próxima rodada.
          const tamanho = achado.arquivos.reduce((soma, a) => soma + a.base64.length, 0);
          if (bytes > 0 && bytes + tamanho > limites.bytesResposta) {
            completo = false;
            break;
          }
          bytes += tamanho;
          achado.observacao = avisos.join("; ");
          resposta.achados.push(achado);
          ignorar.add(id);
          resultado.achados++;
          log(`  achou ${achado.chavePortal}${achado.arquivos.length ? ` (${achado.arquivos.map((a) => a.tipo).join(" + ")})` : ""}`);
        }
        errosSeguidos = 0;
      } catch (e) {
        const erro = paraErroLote(e, "resultado");
        resultado.erro = erro.mensagem;
        resultado.print = erro.print;
        errosSeguidos++;
        log(`${rotulo(janela)}: erro — ${erro.mensagem}`);
        resposta.janelasConcluidas.push(resultado);
        if (errosSeguidos >= 3) {
          resposta.erro = { ...erro, mensagem: `Três dias seguidos com erro. Último: ${erro.mensagem}` };
          break;
        }
        try {
          await portal.abrirTela(pedido.tela); // recomeça a tela antes do próximo dia
        } catch (e2) {
          resposta.erro = paraErroLote(e2, "menu");
          break;
        }
        continue;
      }
      for (const chave of encontradosNoDia) documentos.remover(chave);
      if (!completo) {
        log(`${rotulo(janela)}: continua na próxima rodada`);
        break;
      }
      log(`${rotulo(janela)}: ${resultado.linhas} linha(s) no portal, ${resultado.achados} da amostra`);
      resposta.janelasConcluidas.push(resultado);
    }
  } catch (e) {
    resposta.erro = paraErroLote(e);
    registrar("buscar", e, resposta.erro);
    log(`Parou: ${resposta.erro.mensagem}`);
  } finally {
    await navegador?.close().catch(() => {});
  }
  return resposta;
}

export interface RespostaFundos {
  fundos: string[]; // "NOME — CPF/CNPJ — TIPO", como a janela "Alterar" mostra
  certificado?: string;
  erro?: ErroLote;
}

/** Só entra e lista os fundos da janela "Alterar" (não troca nada). */
export async function listarFundos(acesso: Acesso, opcoes: OpcoesLote = {}): Promise<RespostaFundos> {
  const certificado = acesso.certificado ? descreverCertificado(acesso.certificado) : undefined;
  if (acesso.problema || !acesso.certificado) {
    const erro = { etapa: "login", mensagem: acesso.problema ?? "Falta o certificado da CRDC." };
    console.error(`[fundos] etapa=login: ${erro.mensagem}`);
    return { fundos: [], certificado, erro };
  }
  const url = opcoes.url ?? S.URL_PORTAL;
  let navegador: Browser | undefined;
  try {
    navegador = await (opcoes.abrir ?? abrirNavegador)();
    const page = await (await novoContexto(navegador, acesso, url, opcoes)).newPage();
    page.setDefaultTimeout(S.TEMPO_PADRAO);
    const portal = new PortalCRDC(page);
    await portal.entrar(url, acesso);
    const entidades = await portal.listarFundos();
    return { fundos: entidades.map(rotuloEntidade), certificado };
  } catch (e) {
    const erro = paraErroLote(e, "fundo");
    registrar("fundos", e, erro);
    return { fundos: [], certificado, erro };
  } finally {
    await navegador?.close().catch(() => {});
  }
}
