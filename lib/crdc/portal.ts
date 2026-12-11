// Passos no portal da CRDC, feitos com o Playwright.
// Os textos e seletores da tela ficam em seletores.ts.
import { readFile } from "node:fs/promises";
import type { Download, Locator, Page, Request } from "playwright-core";

import { formatarData } from "./periodos.ts";
import * as S from "./seletores.ts";
import { opcoesParecidas } from "./texto.ts";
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

export interface Acesso {
  nome: string; // "Azumi" ou "Planner"
  usuario: string;
  senha: string;
}

type Escopo = Page | Locator;

/** Lê a tabela que tem a coluna procurada e marca as linhas para o Playwright achar depois. */
const LER_TABELA = (arg: { exatos: string[]; contem: string }) => {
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
  const blocos = Array.from(document.querySelectorAll(".ui-datatable, .p-datatable, table")).filter(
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

function extensao(nome: string): string {
  const m = /\.[a-z0-9]{2,5}$/i.exec(nome);
  return m ? m[0].toLowerCase() : "";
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

  private async acharClicavel(escopo: Escopo, nome: RegExp, descricao: string, etapa: string, ultimo = false) {
    const alvo = this.clicaveis(escopo, nome);
    if (!(await this.aparece(alvo, S.TEMPO_PADRAO))) throw await this.erro(etapa, `Não achei ${descricao} na tela.`);
    return ultimo ? alvo.last() : alvo.first();
  }

  private async clicarEEsperar(alvo: Locator): Promise<void> {
    await alvo.click();
    await this.esperar();
  }

  private async janelaAberta(): Promise<Locator | null> {
    const janelas = this.visiveis(this.page.locator(S.JANELAS));
    return (await janelas.count()) ? janelas.last() : null;
  }

  private async esperarJanela(ms = 5_000): Promise<Locator | null> {
    const janelas = this.visiveis(this.page.locator(S.JANELAS));
    return (await this.aparece(janelas, ms)) ? janelas.last() : null;
  }

  // ------------------------------------------------------------------ login

  async entrar(url: string, acesso: Acesso): Promise<void> {
    if (!acesso.usuario || !acesso.senha) {
      throw new ErroPortal(`Falta o usuário ou a senha da ${acesso.nome} nas variáveis do app.`, "login");
    }
    this.log(`Abrindo o portal da CRDC (${acesso.nome})`);
    try {
      await this.page.goto(url, { waitUntil: "domcontentloaded", timeout: S.TEMPO_PADRAO * 2 });
    } catch {
      throw await this.erro("login", "O portal da CRDC não abriu. Ele pode estar fora do ar ou bloqueando o acesso a partir do servidor.");
    }
    await this.esperar();
    const senha = this.visiveis(this.page.locator(S.LOGIN_SENHA));
    if (!(await this.aparece(senha, 8_000))) {
      this.log("A tela de login não apareceu; seguindo como já conectado");
      return;
    }
    await this.visiveis(this.page.locator(S.LOGIN_USUARIO)).first().fill(acesso.usuario);
    await senha.first().fill(acesso.senha);
    await this.clicarEEsperar(await this.acharClicavel(this.page, S.BOTAO_ENTRAR, "o botão de entrar", "login"));

    const limite = Date.now() + S.TEMPO_LOGIN;
    while (Date.now() < limite) {
      if (!(await senha.count())) break;
      const erro = this.visiveis(this.page.locator(S.MENSAGENS_ERRO));
      if (await erro.count()) {
        const texto = (await erro.first().innerText()).trim();
        throw await this.erro("login", `O portal recusou o login da ${acesso.nome}: "${texto}". Confira usuário e senha nas variáveis do app.`);
      }
      await this.page.waitForTimeout(500);
    }
    if (await senha.count()) {
      throw await this.erro(
        "login",
        "Não saí da tela de login. Se o portal pede captcha ou código por e-mail/SMS, esse passo não dá para automatizar.",
      );
    }
    await this.esperar();
    await this.fecharInfo();
    this.log("Login feito");
  }

  // ------------------------------------------------------------------ fundo

  /** Nomes dos fundos da janela "Alterar" (pode voltar vazio se a lista for de digitar). */
  async listarFundos(): Promise<string[]> {
    await this.clicarEEsperar(await this.acharClicavel(this.page, S.BOTAO_ALTERAR, 'o botão "Alterar" (troca de fundo)', "fundo"));
    const escopo = ((await this.esperarJanela()) ?? this.page) as Locator;

    let maiorLista: string[] = [];
    for (const lista of await this.visiveis(escopo.locator("select")).all()) {
      const textos = await lista.evaluate((s) => Array.from((s as HTMLSelectElement).options).map((o) => o.text.trim()));
      if (textos.length > maiorLista.length) maiorLista = textos;
    }
    if (!maiorLista.length) {
      const menus = this.visiveis(escopo.locator(S.LISTAS_SUSPENSAS));
      if (await menus.count()) {
        await menus.first().click();
        const itens = this.visiveis(this.page.locator(S.ITENS_LISTA_SUSPENSA));
        if (await this.aparece(itens, 5_000)) maiorLista = (await itens.allInnerTexts()).map((t) => t.trim());
        await this.page.keyboard.press("Escape");
      }
    }
    return [...new Set(maiorLista.filter((t) => t && !/^selecione/i.test(t)))];
  }

  /** Troca o fundo pela janela "Alterar". Devolve o nome do fundo como aparece na CRDC. */
  async escolherFundo(fundo: string): Promise<string> {
    this.log(`Escolhendo o fundo ${fundo}`);
    await this.clicarEEsperar(await this.acharClicavel(this.page, S.BOTAO_ALTERAR, 'o botão "Alterar" (troca de fundo)', "fundo"));
    const escopo = (await this.esperarJanela()) ?? this.page;
    const escolhido = await this.escolherOpcao(escopo, fundo);
    await this.clicarEEsperar(
      await this.acharClicavel(escopo, S.BOTAO_ALTERAR, 'o botão "Alterar" da janela de fundos', "fundo", true),
    );
    await this.fecharInfo();
    this.log(`Fundo escolhido: ${escolhido}`);
    return escolhido;
  }

  private async indiceDaOpcao(textos: string[], desejado: string): Promise<number> {
    const { indices, exato } = opcoesParecidas(textos, desejado);
    if (!indices.length) return -1;
    if (indices.length > 1 && !exato) {
      const nomes = indices.slice(0, 8).map((i) => textos[i]).join("; ");
      throw await this.erro("fundo", `Mais de um fundo contém "${desejado}": ${nomes}. Escreva o nome completo.`);
    }
    return indices[0];
  }

  private async escolherOpcao(escopo: Escopo, desejado: string): Promise<string> {
    const e = escopo as Locator;
    // 1) lista comum (<select>)
    for (const lista of await this.visiveis(e.locator("select")).all()) {
      const opcoes = await lista.evaluate((s) =>
        Array.from((s as HTMLSelectElement).options).map((o) => ({ valor: o.value, texto: o.text.trim() })),
      );
      const i = await this.indiceDaOpcao(opcoes.map((o) => o.texto), desejado);
      if (i >= 0) {
        await lista.selectOption(opcoes[i].valor);
        await this.esperar();
        return opcoes[i].texto;
      }
    }
    // 2) lista do PrimeFaces (abre ao clicar)
    const menus = this.visiveis(e.locator(S.LISTAS_SUSPENSAS));
    if (await menus.count()) {
      await menus.first().click();
      const itens = this.visiveis(this.page.locator(S.ITENS_LISTA_SUSPENSA));
      if (await this.aparece(itens, 5_000)) {
        const textos = (await itens.allInnerTexts()).map((t) => t.trim());
        const i = await this.indiceDaOpcao(textos, desejado);
        if (i >= 0) {
          await itens.nth(i).click();
          await this.esperar();
          return textos[i];
        }
      }
      await this.page.keyboard.press("Escape");
    }
    // 3) campo de digitar com sugestões
    const campos = this.visiveis(e.locator('input[type="text"]:not([readonly]), input:not([type]):not([readonly]), input[type="search"]'));
    if (await campos.count()) {
      await campos.first().fill("");
      await campos.first().pressSequentially(desejado.slice(0, 40), { delay: 40 });
      await this.esperar();
      const sugestoes = this.visiveis(this.page.locator(S.SUGESTOES_AUTOCOMPLETAR));
      if (await this.aparece(sugestoes, 5_000)) {
        const textos = (await sugestoes.allInnerTexts()).map((t) => t.trim());
        const i = await this.indiceDaOpcao(textos, desejado);
        if (i >= 0) {
          await sugestoes.nth(i).click();
          await this.esperar();
          return textos[i];
        }
      }
    }
    // 4) nome clicável numa lista ou tabela
    const texto = this.visiveis(e.getByText(desejado));
    if (await texto.count()) {
      await texto.first().click();
      await this.esperar();
      return desejado;
    }
    throw await this.erro("fundo", `Não encontrei o fundo "${desejado}" na lista da CRDC. Use "Carregar fundos" para ver os nomes.`);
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

  private itemDeMenu(nome: RegExp): Locator {
    const p = this.page;
    return this.visiveis(
      p
        .getByRole("menuitem", { name: nome })
        .or(p.getByRole("link", { name: nome }))
        .or(p.getByRole("button", { name: nome }))
        .or(p.getByRole("tab", { name: nome }))
        .or(p.getByText(nome)),
    );
  }

  async abrirTela(tela: "duplicatas" | "termos"): Promise<void> {
    const caminho = tela === "duplicatas" ? S.MENU_DUPLICATAS : S.MENU_TERMOS;
    const nomeTela = tela === "duplicatas" ? "Gestão de Duplicatas" : "Termos > Formalização";
    this.log(`Abrindo ${nomeTela}`);
    for (let i = 0; i < caminho.length; i++) {
      const ultimo = i === caminho.length - 1;
      const item = this.itemDeMenu(caminho[i]);
      if (!(await this.aparece(item, ultimo ? S.TEMPO_PADRAO : 3_000))) {
        if (ultimo) throw await this.erro("menu", `Não achei "${nomeTela}" no menu do portal.`);
        continue; // o menu de cima pode não existir; tenta o próximo
      }
      if (!ultimo) {
        // Submenus costumam abrir passando o mouse; se não abrir, clica.
        await item.first().hover().catch(() => {});
        if (!(await this.aparece(this.itemDeMenu(caminho[i + 1]), 1_000))) {
          await item.first().click();
          await this.esperar();
        }
        continue;
      }
      await this.clicarEEsperar(item.first());
    }
    await this.fecharInfo(1_500);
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
        const escopo = ((await this.janelaAberta()) ?? this.page) as Locator;
        for (const seletor of S.CAMPOS_DATA) {
          const campos = this.visiveis(escopo.locator(seletor));
          if ((await campos.count()) >= 2) return [campos.nth(0), campos.nth(1)];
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
      await this.clicarEEsperar(await this.acharClicavel(this.page, S.BOTAO_FILTROS, 'o botão "Filtros"', "filtro"));
      campos = await this.camposData(5_000);
      if (!campos) throw await this.erro("filtro", 'Cliquei em "Filtros", mas não achei os campos de data (de / até).');
    }
    await this.preencherData(campos[0], de, "data inicial");
    await this.preencherData(campos[1], ate, "data final");
    const escopo = (await this.janelaAberta()) ?? this.page;
    await this.clicarEEsperar(await this.acharClicavel(escopo, S.BOTAO_FILTRAR, 'o botão "Filtrar"', "filtro"));
    await this.fecharInfo(800);
  }

  private async preencherData(campo: Locator, iso: string, descricao: string): Promise<void> {
    if ((await campo.getAttribute("type")) === "date") {
      await campo.fill(iso);
      return;
    }
    const texto = formatarData(iso, S.FORMATO_DATA);
    const confere = async () => (await campo.inputValue()).trim().startsWith(texto);
    const somenteLeitura = await campo.evaluate((el) => (el as HTMLInputElement).readOnly || (el as HTMLInputElement).disabled);

    if (!somenteLeitura) {
      await campo.click();
      await campo.fill("");
      await campo.pressSequentially(texto, { delay: 25 });
    }
    // Do jeito que é feito à mão: escolher o dia no calendário.
    if (!(await confere())) await this.escolherNoCalendario(campo, iso).catch(() => {});
    // Último recurso: escrever direto no campo.
    if (!(await confere())) {
      await campo.evaluate((el, valor) => {
        const input = el as HTMLInputElement;
        input.value = valor;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, texto);
    }
    await this.fecharCalendario(campo);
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

  private async lerPagina(coluna: S.Coluna): Promise<{ cabecalho: string[]; linhas: LinhaPortal[] } | null> {
    const dados = await this.page.evaluate(LER_TABELA, { exatos: coluna.exatos, contem: coluna.contem });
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
      const assinatura = pagina.linhas.map((l) => l.celulas.join("|")).join("\n");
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
   */
  async baixar(linha: LinhaPortal, padrao: RegExp, nomeBase: string): Promise<Arquivo | null> {
    const l = linha.local;
    const alvo = this.visiveis(
      l.getByRole("link", { name: padrao }).or(l.getByRole("button", { name: padrao })).or(l.getByTitle(padrao)),
    );
    if (!(await alvo.count())) return null;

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
      await alvo.first().click();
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
