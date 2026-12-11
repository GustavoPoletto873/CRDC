// Passos no portal da CRDC, feitos com o Playwright.
// Os textos e seletores da tela ficam em seletores.ts.
import { readFile } from "node:fs/promises";
import type { Download, Locator, Page, Request, Response } from "playwright-core";

import type { Acesso } from "./certificado.ts";
import { entidadesDaTabela, escolherEntidade, nomeProcurado, rotuloEntidade, type Entidade } from "./fundos.ts";
import { dataConfere, valorDaData, type Ponta } from "./periodos.ts";
import * as S from "./seletores.ts";
import type { ArquivoBaixado } from "./tipos.ts";

/** Algo na tela não estava como esperado. A mensagem diz o que aconteceu, em português. */
export class ErroPortal extends Error {
  etapa: string;
  print?: string; // JPEG em base64 da tela no momento do erro

  constructor(mensagem: string, etapa: string, print?: string) {
    super(mensagem);
    this.name = "ErroPortal";
    this.etapa = etapa;
    this.print = print;
  }
}

export interface LinhaPortal {
  indice: number;
  celulas: string[];
  valores: Record<string, string>; // coluna -> texto
  chave: string; // texto da coluna usada no cruzamento
  local: Locator;
}

export type Arquivo = ArquivoBaixado;

interface Tabela {
  cabecalho: string[];
  linhas: LinhaPortal[];
}

interface PaginaDeFundos {
  entidades: Entidade[];
  linhas: LinhaPortal[];
}

type Escopo = Page | Locator;

/**
 * Lê, dentro de `raiz`, a tabela que tem a coluna procurada e marca as linhas
 * (data-crdc-linha) para o Playwright achar depois.
 */
const LER_TABELA = (raiz: Element, arg: { exatos: string[]; contem: string }) => {
  const norm = (s: string) =>
    (s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const visivel = (el: Element) => {
    const h = el as HTMLElement;
    return !!(h.offsetWidth || h.offsetHeight || h.getClientRects().length);
  };
  const exatos = arg.exatos.map(norm);
  const contem = norm(arg.contem);
  document.querySelectorAll("[data-crdc-linha]").forEach((e) => e.removeAttribute("data-crdc-linha"));
  document.querySelectorAll("[data-crdc-tabela]").forEach((e) => e.removeAttribute("data-crdc-tabela"));
  const blocos = Array.from(raiz.querySelectorAll(".ui-datatable, .p-datatable, table")).filter(
    (el) => visivel(el) && !(el.tagName === "TABLE" && el.closest(".ui-datatable, .p-datatable")),
  );
  for (const modo of ["exato", "contem"]) {
    for (const bloco of blocos) {
      let cab = Array.from(bloco.querySelectorAll("thead th"));
      if (!cab.length) {
        const primeira = bloco.querySelector("tr");
        cab = primeira ? Array.from(primeira.querySelectorAll("th")) : [];
      }
      const nomes = cab.map((th) => {
        const titulo = th.querySelector(".ui-column-title, .p-column-title") as HTMLElement | null;
        return ((titulo || (th as HTMLElement)).innerText || "").trim();
      });
      const coluna = nomes.findIndex((n) =>
        modo === "exato" ? exatos.includes(norm(n)) : !!contem && norm(n).includes(contem),
      );
      if (coluna < 0) continue;
      bloco.setAttribute("data-crdc-tabela", "1");
      const ehTabela = bloco.tagName === "TABLE";
      const linhas = Array.from(bloco.querySelectorAll("tbody tr")).filter((tr) => {
        if (!visivel(tr)) return false;
        if (tr.classList.contains("ui-datatable-empty-message") || tr.classList.contains("p-datatable-emptymessage")) return false;
        if (ehTabela ? tr.closest("table") !== bloco : tr.closest(".ui-datatable, .p-datatable") !== bloco) return false;
        if (tr.parentElement && tr.parentElement.closest("td")) return false; // tabela dentro de célula
        return Array.from(tr.children).filter((c) => c.tagName === "TD").length >= Math.min(2, nomes.length);
      });
      return {
        cabecalho: nomes,
        coluna,
        linhas: linhas.map((tr, i) => {
          tr.setAttribute("data-crdc-linha", String(i));
          return Array.from(tr.children)
            .filter((c) => c.tagName === "TD")
            .map((td) => ((td as HTMLElement).innerText || "").trim());
        }),
      };
    }
  }
  return null;
};

/** Acha os campos de data pelos rótulos ("DE" / "ATÉ") e marca com data-crdc-data. */
const MARCAR_DATAS = (raiz: Element, arg: { de: string[]; ate: string[] }) => {
  const norm = (s: string) =>
    (s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[:*]/g, " ").replace(/\s+/g, " ").trim();
  const visivel = (el: Element) => {
    const h = el as HTMLElement;
    return !!(h.offsetWidth || h.offsetHeight || h.getClientRects().length);
  };
  document.querySelectorAll("[data-crdc-data]").forEach((e) => e.removeAttribute("data-crdc-data"));
  const pareceData = (i: HTMLInputElement) =>
    !i.value.trim() ||
    /\d{1,2}\/\d{1,2}\/\d{4}/.test(i.value) ||
    !!i.closest(".ui-calendar, .p-calendar, .p-datepicker") ||
    i.classList.contains("hasDatepicker");
  const campos = Array.from(raiz.querySelectorAll("input")).filter(
    (i) => !["hidden", "checkbox", "radio", "button", "submit"].includes((i.type || "").toLowerCase()) && visivel(i),
  );
  const achar = (nomes: string[]) => {
    const rotulos = Array.from(raiz.querySelectorAll("label, span, td, th, div, legend, b, strong, p")).filter(
      (el) => visivel(el) && nomes.includes(norm((el as HTMLElement).innerText)),
    );
    for (const r of rotulos) {
      const para = r.getAttribute("for");
      let campo: Element | null = para ? document.getElementById(para) || document.getElementById(`${para}_input`) : null;
      if (campo && campo.tagName !== "INPUT") campo = campo.querySelector("input");
      if (!campo) campo = r.querySelector("input");
      if (!campo) campo = campos.find((c) => r.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING) ?? null;
      const input = campo as HTMLInputElement | null;
      if (input && campos.includes(input) && pareceData(input)) return input;
    }
    return null;
  };
  const de = achar(arg.de);
  const ate = achar(arg.ate);
  if (!de || !ate || de === ate) return false;
  de.setAttribute("data-crdc-data", "de");
  ate.setAttribute("data-crdc-data", "ate");
  return true;
};

/** A tela ainda está trabalhando (fila de AJAX do PrimeFaces ou tela bloqueada)? */
const TELA_OCUPADA = () => {
  try {
    const w = window as unknown as { PrimeFaces?: { ajax?: { Queue?: { isEmpty?: () => boolean } } } };
    const fila = w.PrimeFaces?.ajax?.Queue;
    if (fila && typeof fila.isEmpty === "function" && !fila.isEmpty()) return true;
  } catch {
    // sem PrimeFaces
  }
  return Array.from(document.querySelectorAll(".ui-blockui, .blockUI.blockOverlay")).some(
    (e) => !!((e as HTMLElement).offsetWidth || (e as HTMLElement).offsetHeight),
  );
};

/** Mês e ano mostrados no calendário (jQuery UI ou PrimeFaces). */
const MES_DO_CALENDARIO = (el: Element) => {
  const pt = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const en = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const selMes = el.querySelector("select.ui-datepicker-month") as HTMLSelectElement | null;
  const selAno = el.querySelector("select.ui-datepicker-year") as HTMLSelectElement | null;
  const titulo = (el.querySelector(".ui-datepicker-title, .p-datepicker-title") as HTMLElement | null)?.innerText ?? "";
  const texto = titulo.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  let mes = selMes ? Number(selMes.value) + 1 : 0;
  let ano = selAno ? Number(selAno.value) : 0;
  if (!ano) ano = Number((texto.match(/\d{4}/) ?? ["0"])[0]);
  if (!mes) {
    for (const palavra of texto.match(/[a-z]+/g) ?? []) {
      const k = palavra.slice(0, 3);
      const i = pt.indexOf(k) >= 0 ? pt.indexOf(k) : en.indexOf(k);
      if (i >= 0) {
        mes = i + 1;
        break;
      }
    }
  }
  return mes && ano ? { mes, ano } : null;
};

/** Texto, título e descrição de um botão, para conferir o que ele faz antes de clicar. */
const DESCREVER_BOTAO = (el: Element) =>
  [
    (el as HTMLElement).innerText,
    el.getAttribute("title"),
    el.getAttribute("aria-label"),
    el.getAttribute("value"),
    el.querySelector("[title]")?.getAttribute("title"),
    el.querySelector("img[alt]")?.getAttribute("alt"),
  ]
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

function extensao(nome: string): string {
  const m = /\.[a-z0-9]{2,5}$/i.exec(nome);
  return m ? m[0].toLowerCase() : "";
}

function assinaturaDaPagina(linhas: Array<{ celulas: string[] }>): string {
  return linhas.map((l) => l.celulas.join("|")).join("\n");
}

/** As entidades de todas as páginas, cada uma uma vez só (a paginação da CRDC pode repetir linhas). */
function semRepeticao(paginas: PaginaDeFundos[]): Entidade[] {
  const vistas = new Map<string, Entidade>();
  for (const pagina of paginas) {
    for (const e of pagina.entidades) if (!vistas.has(rotuloEntidade(e))) vistas.set(rotuloEntidade(e), e);
  }
  return [...vistas.values()];
}

export class PortalCRDC {
  readonly page: Page;
  private log: (mensagem: string) => void;
  private abertas = new Map<Request, number>();

  constructor(page: Page, log: (mensagem: string) => void = () => {}) {
    this.page = page;
    this.log = log;
    // O JSF atualiza a tela com POSTs (AJAX). Contar os que estão em andamento diz quando a tela terminou.
    page.on("request", (r) => {
      if (S.SITE_WEB_PKI.test(r.url())) return; // cancelada pelo contexto (lote.ts)
      if (r.method() === "POST" || r.resourceType() === "document") this.abertas.set(r, Date.now());
    });
    const terminou = (r: Request) => void this.abertas.delete(r);
    page.on("requestfinished", terminou);
    page.on("requestfailed", terminou);
  }

  // ------------------------------------------------------------------ utilidades

  private visiveis(local: Locator): Locator {
    return local.filter({ visible: true });
  }

  private clicaveis(escopo: Escopo, nome: RegExp): Locator {
    const e = escopo as Locator;
    return this.visiveis(
      e.getByRole("button", { name: nome }).or(e.getByRole("link", { name: nome })).or(e.getByRole("menuitem", { name: nome })),
    );
  }

  private async aparece(local: Locator, ms: number): Promise<boolean> {
    try {
      await local.first().waitFor({ state: "visible", timeout: ms });
      return true;
    } catch {
      return false;
    }
  }

  /** Espera a tela parar de conversar com o servidor. */
  async esperar(maximo = S.TEMPO_AJAX): Promise<void> {
    await this.page.waitForTimeout(200);
    const limite = Date.now() + maximo;
    let quietaDesde = 0;
    while (Date.now() < limite) {
      const agora = Date.now();
      let ocupada = [...this.abertas.values()].some((inicio) => agora - inicio < 20_000);
      if (!ocupada) ocupada = await this.page.evaluate(TELA_OCUPADA).catch(() => true);
      if (ocupada) quietaDesde = 0;
      else {
        quietaDesde ||= Date.now();
        if (Date.now() - quietaDesde >= 400) return;
      }
      await this.page.waitForTimeout(100);
    }
  }

  /** Cria o erro com um print da tela, para mostrar no app. */
  async erro(etapa: string, mensagem: string): Promise<ErroPortal> {
    let print: string | undefined;
    try {
      print = (await this.page.screenshot({ type: "jpeg", quality: 55, timeout: 10_000 })).toString("base64");
    } catch {
      // sem print
    }
    return new ErroPortal(mensagem, etapa, print);
  }

  private async acharClicavel(escopo: Escopo, nome: RegExp, descricao: string, etapa: string) {
    const alvo = this.clicaveis(escopo, nome);
    if (!(await this.aparece(alvo, S.TEMPO_PADRAO))) throw await this.erro(etapa, `Não achei ${descricao} na tela.`);
    return alvo.first();
  }

  private async clicarEEsperar(alvo: Locator): Promise<void> {
    await alvo.click();
    await this.esperar();
  }

  private async janelaAberta(): Promise<Locator | null> {
    const janelas = this.visiveis(this.page.locator(S.JANELAS));
    return (await janelas.count()) ? janelas.last() : null;
  }

  // ------------------------------------------------------------------ entrada

  /** Abre o portal. O certificado vai na conexão (clientCertificates do contexto), não num formulário. */
  async entrar(url: string, acesso: Acesso): Promise<void> {
    if (acesso.problema) throw new ErroPortal(acesso.problema, "login");
    if (!acesso.certificado) throw new ErroPortal("Falta o certificado da CRDC nas variáveis do app.", "login");
    const titular = acesso.certificado.titular;
    this.log(`Abrindo o portal da CRDC (${acesso.nome}) com o certificado de ${titular}`);

    let resposta: Response | null = null;
    try {
      resposta = await this.page.goto(url, { waitUntil: "domcontentloaded", timeout: S.TEMPO_PADRAO * 2 });
    } catch (e) {
      const texto = e instanceof Error ? e.message : String(e);
      if (/ssl|cert|tls|handshake/i.test(texto)) {
        const codigo = (/net::[A-Z_]+/.exec(texto) ?? ["erro na conexão segura"])[0];
        throw await this.erro(
          "login",
          `A CRDC não aceitou a conexão com o certificado de ${titular} (${codigo}). Confira se é o certificado de acesso à CRDC e se está na validade.`,
        );
      }
      throw await this.erro("login", "O portal da CRDC não abriu. Ele pode estar fora do ar ou bloqueando o acesso a partir do servidor.");
    }
    await this.esperar();

    const status = resposta?.status() ?? 0;
    const alterar = this.clicaveis(this.page, S.BOTAO_ALTERAR);
    if (status >= 400 || !(await this.aparece(alterar, S.TEMPO_LOGIN))) {
      const texto = (await this.page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").trim();
      if (status === 401 || status === 403 || S.TEXTO_SEM_CERTIFICADO.test(texto)) {
        throw await this.erro(
          "login",
          `A CRDC recusou o certificado de ${titular}${status ? ` (código ${status})` : ""}. Confira se ele é o certificado de acesso à CRDC, cadastrado para este usuário.`,
        );
      }
      if (status >= 400) throw await this.erro("login", `O portal respondeu com erro ${status}: "${texto.slice(0, 160)}".`);
      throw await this.erro("login", 'Entrei no portal, mas não achei o botão "Alterar" no topo da tela.');
    }
    await this.fecharInfo();
    this.log("Portal aberto");
  }

  // ------------------------------------------------------------------ fundo

  /** Clica em "Alterar" no topo e devolve a janela "Alterar tipo de acesso". */
  private async abrirTrocaDeAcesso(): Promise<Locator> {
    const janelas = this.visiveis(this.page.locator(S.JANELAS));
    const certa = janelas.filter({ hasText: S.TEXTO_JANELA_FUNDOS });
    if (await certa.count()) return certa.last(); // já está aberta
    await this.clicarEEsperar(await this.acharClicavel(this.page, S.BOTAO_ALTERAR, 'o botão "Alterar" no topo', "fundo"));
    if (await this.aparece(certa, 10_000)) return certa.last();
    if (await this.aparece(janelas, 2_000)) return janelas.last();
    throw await this.erro("fundo", 'Cliquei em "Alterar", mas a janela "Alterar tipo de acesso" não abriu.');
  }

  /** Lê a página atual da tabela NOME | CPF/CNPJ | TIPO da janela (espera ela carregar). */
  private async lerJanela(janela: Locator, espera = 10_000): Promise<PaginaDeFundos | null> {
    const limite = Date.now() + espera;
    for (;;) {
      const dados = await janela
        .evaluate(LER_TABELA, { exatos: S.COLUNA_CPF_CNPJ.exatos, contem: S.COLUNA_CPF_CNPJ.contem })
        .catch(() => null);
      if (dados) {
        const linhas = dados.linhas.map((celulas, indice) => ({
          indice,
          celulas,
          valores: Object.fromEntries(dados.cabecalho.map((nome, j) => [nome || `Coluna ${j + 1}`, celulas[j] ?? ""])),
          chave: celulas[dados.coluna] ?? "",
          local: janela.locator(`[data-crdc-linha="${indice}"]`),
        }));
        return { entidades: entidadesDaTabela(dados.cabecalho, dados.linhas), linhas };
      }
      if (Date.now() >= limite) return null;
      await this.page.waitForTimeout(300);
    }
  }

  /** Escreve o nome no campo NOME da janela e clica em FILTRAR. Devolve false se a janela não tem filtro. */
  private async filtrarJanela(janela: Locator, nome: string): Promise<boolean> {
    const campo = this.visiveis(janela.locator(S.CAMPO_NOME_FUNDO)).first();
    const botao = this.clicaveis(janela, S.BOTAO_FILTRAR);
    if (!(await campo.count()) || !(await botao.count())) return false;
    await campo.fill(nome);
    await this.clicarEEsperar(botao.first());
    return true;
  }

  /** Todas as páginas da tabela da janela. */
  private async *paginasDaJanela(janela: Locator): AsyncGenerator<PaginaDeFundos> {
    const vistas = new Set<string>();
    for (let numero = 0; numero < 200; numero++) {
      const pagina = await this.lerJanela(janela, numero ? 5_000 : 10_000);
      if (!pagina) return;
      const assinatura = assinaturaDaPagina(pagina.linhas);
      if (vistas.has(assinatura)) return; // o paginador não avançou
      vistas.add(assinatura);
      yield pagina;
      const seguinte = this.visiveis(janela.locator(S.PAGINA_SEGUINTE));
      if (!(await seguinte.count())) return;
      await this.clicarEEsperar(seguinte.first());
    }
  }

  /** Fundos (e outros participantes) que o certificado pode escolher na janela "Alterar". */
  async listarFundos(): Promise<Entidade[]> {
    const janela = await this.abrirTrocaDeAcesso();
    let primeira = await this.lerJanela(janela);
    if (primeira && !primeira.linhas.length) {
      await this.filtrarJanela(janela, ""); // a tabela pode começar vazia até clicar em FILTRAR
      primeira = await this.lerJanela(janela);
    }
    if (!primeira) throw await this.erro("fundo", 'A janela "Alterar tipo de acesso" abriu, mas não achei a tabela NOME | CPF/CNPJ | TIPO.');
    const todas = new Map<string, Entidade>();
    for await (const pagina of this.paginasDaJanela(janela)) {
      for (const e of pagina.entidades) if (e.nome) todas.set(rotuloEntidade(e), e);
    }
    await this.fecharJanela(janela);
    return [...todas.values()];
  }

  /** Fecha a janela pelo "X" do título (na CRDC o Esc não fecha). */
  private async fecharJanela(janela: Locator): Promise<void> {
    const fechar = this.visiveis(janela.locator(S.BOTOES_FECHAR_MENSAGEM));
    if (await fechar.count()) await fechar.first().click().catch(() => {});
    else await this.page.keyboard.press("Escape").catch(() => {});
    await this.esperar();
  }

  /** Troca o fundo pela janela "Alterar". Devolve o fundo como aparece na CRDC (NOME — CNPJ — TIPO). */
  async escolherFundo(procurado: string): Promise<string> {
    this.log(`Escolhendo o fundo ${procurado}`);
    const janela = await this.abrirTrocaDeAcesso();
    const nome = nomeProcurado(procurado);
    const filtrou = nome.length >= 3 && (await this.filtrarJanela(janela, nome));

    let paginas = await this.lerTodasAsPaginas(janela);
    let opcoes = semRepeticao(paginas);
    let escolha = escolherEntidade(opcoes, procurado);
    if ("erro" in escolha && escolha.naoAchou && filtrou) {
      // O filtro do portal pode não aceitar o nome do jeito que foi escrito: procura sem filtro.
      await this.filtrarJanela(janela, "");
      paginas = await this.lerTodasAsPaginas(janela);
      opcoes = semRepeticao(paginas);
      escolha = escolherEntidade(opcoes, procurado);
    }
    if ("erro" in escolha) throw await this.erro("fundo", escolha.erro);

    const rotulo = rotuloEntidade(opcoes[escolha.indice]);
    const linha = await this.voltarAoFundo(janela, rotulo, paginas.length, filtrou ? nome : "");
    if (!linha) {
      throw await this.erro("fundo", `Achei "${rotulo}" na lista, mas não consegui voltar à linha dele para clicar em "Alterar".`);
    }
    const botao = this.visiveis(
      linha.local
        .getByRole("button", { name: S.BOTAO_ALTERAR })
        .or(linha.local.getByRole("link", { name: S.BOTAO_ALTERAR }))
        .or(linha.local.getByTitle(S.BOTAO_ALTERAR)),
    );
    if (!(await botao.count())) throw await this.erro("fundo", `A linha de "${rotulo}" não tem o botão "Alterar".`);
    await this.clicarEEsperar(botao.first());
    await this.fecharInfo();
    this.log(`Fundo escolhido: ${rotulo}`);
    return rotulo;
  }

  /** Volta à página da janela onde está o fundo e devolve a linha dele. */
  private async voltarAoFundo(janela: Locator, rotulo: string, paginas: number, filtro: string): Promise<LinhaPortal | null> {
    const nestaPagina = async () => {
      const pagina = await this.lerJanela(janela, 5_000);
      const posicao = pagina ? pagina.entidades.findIndex((e) => rotuloEntidade(e) === rotulo) : -1;
      return posicao >= 0 ? pagina!.linhas[posicao] : null;
    };
    // A leitura parou numa das páginas: o fundo pode estar nela.
    let linha = await nestaPagina();
    if (linha) return linha;
    const primeira = this.visiveis(janela.locator(S.PAGINA_PRIMEIRA));
    if (await primeira.count()) await this.clicarEEsperar(primeira.first());
    else await this.filtrarJanela(janela, filtro);
    for (let p = 0; p <= paginas; p++) {
      linha = await nestaPagina();
      if (linha) return linha;
      const seguinte = this.visiveis(janela.locator(S.PAGINA_SEGUINTE));
      if (!(await seguinte.count())) break;
      await this.clicarEEsperar(seguinte.first());
    }
    return null;
  }

  private async lerTodasAsPaginas(janela: Locator): Promise<PaginaDeFundos[]> {
    const paginas: PaginaDeFundos[] = [];
    for await (const pagina of this.paginasDaJanela(janela)) paginas.push(pagina);
    return paginas;
  }

  /** Fecha a mensagem "INFO" se ela aparecer (nem sempre aparece). */
  async fecharInfo(ms = S.TEMPO_INFO): Promise<boolean> {
    const caixa = this.visiveis(this.page.locator(S.CAIXAS_MENSAGEM)).filter({ hasText: S.TEXTO_INFO });
    if (!(await this.aparece(caixa, ms))) return false;
    const alvo = caixa.first();
    const fechar = this.visiveis(alvo.locator(S.BOTOES_FECHAR_MENSAGEM).or(alvo.getByRole("button", { name: S.BOTAO_OK })));
    if (await fechar.count()) await fechar.first().click();
    else await this.page.keyboard.press("Escape");
    await this.esperar();
    this.log('Mensagem "INFO" fechada');
    return true;
  }

  // ------------------------------------------------------------------ menus

  private itemDeMenu(nome: RegExp): { porPapel: Locator; qualquer: Locator } {
    const p = this.page;
    const porPapel = this.visiveis(
      p
        .getByRole("menuitem", { name: nome })
        .or(p.getByRole("link", { name: nome }))
        .or(p.getByRole("button", { name: nome }))
        .or(p.getByRole("tab", { name: nome })),
    );
    return { porPapel, qualquer: this.visiveis(porPapel.or(p.getByText(nome))) };
  }

  /** O item do menu: de preferência um link/botão; se não houver, o texto. */
  private async melhorItem(nome: RegExp): Promise<Locator> {
    const { porPapel, qualquer } = this.itemDeMenu(nome);
    return (await porPapel.count()) ? porPapel.first() : qualquer.first();
  }

  async abrirTela(tela: "duplicatas" | "termos"): Promise<void> {
    const caminhos = tela === "duplicatas" ? S.MENU_DUPLICATAS : S.MENU_TERMOS;
    const nomeTela = tela === "duplicatas" ? "Gestão de Duplicatas" : "Formalização";
    this.log(`Abrindo ${nomeTela}`);
    // Espera o primeiro item de qualquer caminho aparecer (com uma tabela grande na tela, a busca demora).
    const primeiros = caminhos.map((caminho) => this.itemDeMenu(caminho[0]).qualquer);
    await this.aparece(primeiros.reduce((a, b) => a.or(b)), S.TEMPO_PADRAO);
    for (let c = 0; c < caminhos.length; c++) {
      const caminho = caminhos[c];
      if (!(await primeiros[c].count())) continue;
      for (let i = 0; i < caminho.length; i++) {
        const item = await this.melhorItem(caminho[i]);
        if (i === caminho.length - 1) {
          await this.clicarEEsperar(item);
          break;
        }
        // Submenus costumam abrir passando o mouse; se não abrir, clica.
        await item.hover().catch(() => {});
        if (!(await this.aparece(this.itemDeMenu(caminho[i + 1]).qualquer, 1_000))) await this.clicarEEsperar(item);
      }
      await this.fecharInfo(1_500);
      return;
    }
    throw await this.erro("menu", `Não achei "${nomeTela}" no menu do portal.`);
  }

  // ------------------------------------------------------------------ filtro

  private async camposData(espera = 0): Promise<[Locator, Locator] | null> {
    const limite = Date.now() + espera;
    for (;;) {
      if (S.CAMPO_DATA_DE && S.CAMPO_DATA_ATE) {
        const de = this.visiveis(this.page.locator(S.CAMPO_DATA_DE)).first();
        const ate = this.visiveis(this.page.locator(S.CAMPO_DATA_ATE)).first();
        if ((await de.count()) && (await ate.count())) return [de, ate];
      } else {
        const janela = await this.janelaAberta();
        const escopos = janela ? [janela, this.page.locator("body")] : [this.page.locator("body")];
        for (const escopo of escopos) {
          const marcou = await escopo
            .evaluate(MARCAR_DATAS, { de: S.ROTULOS_DATA_DE, ate: S.ROTULOS_DATA_ATE })
            .catch(() => false);
          if (marcou) return [this.page.locator('[data-crdc-data="de"]'), this.page.locator('[data-crdc-data="ate"]')];
          for (const seletor of S.CAMPOS_DATA) {
            const campos = this.visiveis(escopo.locator(seletor));
            if ((await campos.count()) >= 2) return [campos.nth(0), campos.nth(1)];
          }
        }
      }
      if (Date.now() >= limite) return null;
      await this.page.waitForTimeout(250);
    }
  }

  /** Filtros → data de / até → Filtrar. */
  async filtrarPeriodo(de: string, ate: string): Promise<void> {
    let campos = await this.camposData();
    if (!campos) {
      if (!(await this.abrirFiltros())) {
        throw await this.erro("filtro", 'Não achei os campos de data (DE / ATÉ) nem o painel "Filtros".');
      }
      campos = await this.camposData(5_000);
      if (!campos) throw await this.erro("filtro", 'Abri "Filtros", mas não achei os campos de data (DE / ATÉ).');
    }
    await this.preencherData(campos[0], de, "de", "data inicial (DE)");
    await this.preencherData(campos[1], ate, "ate", "data final (ATÉ)");
    const escopo = (await this.janelaAberta()) ?? this.page;
    let filtrar = this.clicaveis(escopo, S.BOTAO_FILTRAR);
    if (!(await filtrar.count())) filtrar = this.clicaveis(this.page, S.BOTAO_FILTRAR);
    if (!(await this.aparece(filtrar, S.TEMPO_PADRAO))) throw await this.erro("filtro", 'Não achei o botão "Filtrar".');
    await this.clicarEEsperar(filtrar.first());
    await this.fecharInfo(800);
  }

  /** Abre o painel "Filtros". Na CRDC é o "+" ao lado do título (o título sozinho não abre). */
  private async abrirFiltros(): Promise<boolean> {
    const titulo = this.visiveis(this.page.locator(S.TITULO_PAINEL).filter({ hasText: S.BOTAO_FILTROS }));
    const qualquer = this.visiveis(this.clicaveis(this.page, S.BOTAO_FILTROS).or(this.page.getByText(S.BOTAO_FILTROS)));
    if (!(await this.aparece(titulo.or(qualquer), S.TEMPO_PADRAO))) return false;
    const mais = this.visiveis(titulo.first().locator(S.ABRIR_PAINEL));
    if ((await titulo.count()) && (await mais.count())) await this.clicarEEsperar(mais.first());
    else await this.clicarEEsperar(qualquer.first());
    return true;
  }

  private async escreverNoCampo(campo: Locator, texto: string): Promise<void> {
    await campo.evaluate((el, valor) => {
      const input = el as HTMLInputElement;
      input.value = valor;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, texto);
  }

  private async preencherData(campo: Locator, iso: string, ponta: Ponta, descricao: string): Promise<void> {
    const tipo = await campo.getAttribute("type");
    if (tipo === "date") return void (await campo.fill(iso));
    if (tipo === "datetime-local") return void (await campo.fill(`${iso}T${ponta === "de" ? "00:00" : "23:59"}`));

    const texto = valorDaData(iso, ponta, await campo.inputValue(), S.FORMATO_DATA);
    const confere = async () => dataConfere(await campo.inputValue(), iso, ponta, S.FORMATO_DATA);
    const somenteLeitura = await campo.evaluate((el) => (el as HTMLInputElement).readOnly || (el as HTMLInputElement).disabled);

    if (!somenteLeitura) {
      await campo.click();
      await campo.fill("");
      await campo.pressSequentially(texto, { delay: 25 });
    }
    // Do jeito que é feito à mão: escolher o dia no calendário.
    if (!(await confere())) await this.escolherNoCalendario(campo, iso).catch(() => {});
    // O calendário pode trocar a hora (o "até" precisa terminar às 23:59:59): corrige no campo.
    if (!(await confere())) await this.escreverNoCampo(campo, texto);
    await this.fecharCalendario(campo);
    if (!(await confere())) await this.escreverNoCampo(campo, texto);
    if (!(await confere())) throw await this.erro("filtro", `Não consegui colocar ${texto} na ${descricao}.`);
  }

  private async escolherNoCalendario(campo: Locator, iso: string): Promise<void> {
    const [ano, mes, dia] = iso.split("-").map(Number);
    await campo.click();
    const calendario = this.visiveis(this.page.locator(S.CALENDARIO)).last();
    await calendario.waitFor({ state: "visible", timeout: 5_000 });

    const listaAno = this.visiveis(calendario.locator("select.ui-datepicker-year"));
    if (await listaAno.count()) await listaAno.first().selectOption(String(ano));
    const listaMes = this.visiveis(calendario.locator("select.ui-datepicker-month"));
    if (await listaMes.count()) await listaMes.first().selectOption(String(mes - 1));

    for (let passos = 0; passos < 240; passos++) {
      const atual = await calendario.evaluate(MES_DO_CALENDARIO);
      if (!atual) throw new Error("Não consegui ler o mês do calendário.");
      const diferenca = (ano - atual.ano) * 12 + (mes - atual.mes);
      if (diferenca === 0) break;
      await calendario.locator(diferenca > 0 ? S.CALENDARIO_PROXIMO : S.CALENDARIO_ANTERIOR).first().click();
      await this.page.waitForTimeout(120);
    }
    const doMes = "td:not(.ui-datepicker-other-month):not(.p-datepicker-other-month)";
    await calendario
      .locator(`${doMes} a, ${doMes} > span`)
      .filter({ hasText: new RegExp(`^\\s*${dia}\\s*$`) })
      .first()
      .click();
  }

  private async fecharCalendario(campo: Locator): Promise<void> {
    const calendario = this.visiveis(this.page.locator(S.CALENDARIO));
    if (!(await calendario.count())) return;
    const ultimo = calendario.last();
    const done = this.visiveis(ultimo.locator(".ui-datepicker-close").or(ultimo.getByRole("button", { name: S.BOTAO_DONE })));
    if (await done.count()) await done.first().click();
    else await campo.press("Tab").catch(() => {});
    await this.page.waitForTimeout(150);
  }

  // ------------------------------------------------------------------ resultado

  private async lerPagina(coluna: S.Coluna): Promise<Tabela | null> {
    const dados = await this.page.locator("body").evaluate(LER_TABELA, { exatos: coluna.exatos, contem: coluna.contem });
    if (!dados) return null;
    return {
      cabecalho: dados.cabecalho,
      linhas: dados.linhas.map((celulas, indice) => ({
        indice,
        celulas,
        valores: Object.fromEntries(dados.cabecalho.map((nome, j) => [nome || `Coluna ${j + 1}`, celulas[j] ?? ""])),
        chave: celulas[dados.coluna] ?? "",
        local: this.page.locator(`[data-crdc-linha="${indice}"]`),
      })),
    };
  }

  private async mostrarMaisLinhas(): Promise<boolean> {
    const lista = this.visiveis(this.page.locator('[data-crdc-tabela="1"]').locator(S.LINHAS_POR_PAGINA)).first();
    if (!(await lista.count())) return false;
    const valores = await lista.evaluate((s) => Array.from((s as HTMLSelectElement).options).map((o) => o.value));
    const numeros = valores.map(Number).filter((v) => Number.isFinite(v) && v > 0);
    if (!numeros.length) return false;
    const maior = String(Math.max(...numeros));
    if ((await lista.inputValue()) === maior) return false;
    await lista.selectOption(maior);
    await this.esperar();
    return true;
  }

  /** Todas as linhas do resultado, passando pelas páginas da tabela. */
  async *percorrerResultado(coluna: S.Coluna): AsyncGenerator<LinhaPortal> {
    let pagina = await this.lerPagina(coluna);
    if (!pagina) {
      if (await this.visiveis(this.page.getByText(S.TEXTO_SEM_RESULTADO)).count()) return;
      throw await this.erro("resultado", `Não achei a tabela de resultado com a coluna "${coluna.exatos[0]}".`);
    }
    if (await this.mostrarMaisLinhas()) pagina = (await this.lerPagina(coluna)) ?? pagina;

    const vistas = new Set<string>();
    for (let numero = 1; numero <= 500; numero++) {
      const assinatura = assinaturaDaPagina(pagina.linhas);
      if (vistas.has(assinatura)) break; // o paginador não avançou
      vistas.add(assinatura);
      for (const linha of pagina.linhas) yield linha;

      let seguinte = this.visiveis(this.page.locator('[data-crdc-tabela="1"]').locator(S.PAGINA_SEGUINTE));
      if (!(await seguinte.count())) seguinte = this.visiveis(this.page.locator(S.PAGINA_SEGUINTE));
      if (!(await seguinte.count())) break;
      await this.clicarEEsperar(seguinte.first());
      const nova = await this.lerPagina(coluna);
      if (!nova || !nova.linhas.length) break;
      pagina = nova;
    }
  }

  // ------------------------------------------------------------------ downloads

  /**
   * Clica no botão da linha cujo texto/título bate com o padrão e devolve o arquivo baixado.
   * Devolve null se a linha não tem esse botão (ex.: nem toda duplicata tem XML).
   * Nunca clica em botões de assinar, excluir etc. (S.NUNCA_CLICAR), mesmo que citem "PDF/A".
   */
  async baixar(linha: LinhaPortal, padrao: RegExp, nomeBase: string): Promise<Arquivo | null> {
    const l = linha.local;
    const candidatos = this.visiveis(
      l.getByRole("link", { name: padrao }).or(l.getByRole("button", { name: padrao })).or(l.getByTitle(padrao)),
    );
    let alvo: Locator | null = null;
    for (const candidato of await candidatos.all()) {
      const descricao = await candidato.evaluate(DESCREVER_BOTAO).catch(() => "");
      if (S.NUNCA_CLICAR.test(descricao)) {
        this.log(`  não cliquei em "${descricao}" (botão que muda algo no portal)`);
        continue;
      }
      alvo = candidato;
      break;
    }
    if (!alvo) return null;

    const contexto = this.page.context();
    const baixados: Download[] = [];
    const abas: Page[] = [];
    const aoBaixar = (d: Download) => void baixados.push(d);
    const aoAbrirAba = (aba: Page) => {
      abas.push(aba);
      aba.on("download", aoBaixar);
    };
    this.page.on("download", aoBaixar);
    contexto.on("page", aoAbrirAba);
    try {
      await alvo.click();
      const limite = Date.now() + S.TEMPO_DOWNLOAD;
      let abaAbertaDesde = 0;
      while (!baixados.length && Date.now() < limite) {
        await this.page.waitForTimeout(200);
        // Alguns portais abrem o PDF numa aba em vez de baixar.
        if (abas.some((a) => a.url().startsWith("http"))) {
          abaAbertaDesde ||= Date.now();
          if (Date.now() - abaAbertaDesde > 3_000) break;
        }
      }
      if (baixados.length) {
        const download = baixados[0];
        const caminho = await download.path();
        const conteudo = await readFile(caminho);
        const ext = extensao(download.suggestedFilename()) || (padrao === S.LINK_XML ? ".xml" : ".pdf");
        await download.delete().catch(() => {});
        return { nome: nomeBase + ext, tipo: ext.slice(1), base64: conteudo.toString("base64"), bytes: conteudo.length };
      }
      for (const aba of abas) {
        const url = aba.url();
        if (!url.startsWith("http")) continue;
        const resposta = await contexto.request.get(url);
        if (!resposta.ok()) continue;
        const corpo = await resposta.body();
        const ext = /xml/i.test(resposta.headers()["content-type"] ?? "") ? ".xml" : ".pdf";
        return { nome: nomeBase + ext, tipo: ext.slice(1), base64: corpo.toString("base64"), bytes: corpo.length };
      }
      throw await this.erro("download", "Cliquei no botão de download, mas nenhum arquivo veio.");
    } finally {
      this.page.off("download", aoBaixar);
      contexto.off("page", aoAbrirAba);
      for (const aba of abas) await aba.close().catch(() => {});
      this.abertas.clear(); // o pedido do download não "termina" como os outros
    }
  }
}
