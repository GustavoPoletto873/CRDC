// Tudo o que depende de como a tela da CRDC está montada fica neste arquivo.
// Se a CRDC mudar a tela, ou se algum passo falhar na primeira execução,
// é aqui que se ajusta (veja "Calibrar" no README).

export const URL_PORTAL =
  process.env.CRDC_URL || "https://plataforma.crdc.com.br:8443/portal/comum/consulta/operacao/operacoes.jsf";

// ---------- Entrada (por certificado digital) ----------
// Sem certificado, a CRDC devolve uma página de erro com este texto.
export const TEXTO_SEM_CERTIFICADO = /certificado digital|certificado.*(inv[aá]lido|n[aã]o (foi )?(encontrado|reconhecido))|acesso negado/i;
// Toda tela da CRDC procura a extensão Web PKI (usada só para assinar) e, sem ela, manda o navegador
// para a página de instalação neste site. O app não assina: essa ida é cancelada (veja lote.ts).
export const SITE_WEB_PKI = /^https?:\/\/([a-z0-9-]+\.)*webpkiplugin\.com(:\d+)?\//i;

// ---------- Troca de fundo ----------
// "ALTERAR" no topo (ao lado de "SAIR") abre a janela "ALTERAR TIPO DE ACESSO": um campo NOME,
// o botão FILTRAR e a tabela NOME | CPF/CNPJ | TIPO com um botão "ALTERAR" em cada linha.
export const BOTAO_ALTERAR = /^\s*alterar\s*$/i;
export const JANELAS = '.ui-dialog, [role="dialog"], .modal-dialog';
export const TEXTO_JANELA_FUNDOS = /tipo de acesso|cpf\s*\/\s*cnpj/i;
export const COLUNA_CPF_CNPJ: Coluna = { exatos: ["CPF/CNPJ", "CNPJ/CPF", "CNPJ", "CPF"], contem: "cnpj" };
export const CAMPO_NOME_FUNDO = 'input[type="text"]:not([readonly]), input:not([type]):not([readonly]), input[type="search"]';
export const PAGINA_PRIMEIRA = '.ui-paginator-first:not(.ui-state-disabled), .p-paginator-first:not(.p-disabled):not([disabled])';

// ---------- Mensagem "INFO" (nem sempre aparece) ----------
export const CAIXAS_MENSAGEM =
  '.ui-dialog, [role="dialog"], [role="alertdialog"], .ui-growl-item-container, .ui-messages-info, .ui-message-info, .modal';
export const TEXTO_INFO = /\binfo\b/i;
export const BOTOES_FECHAR_MENSAGEM =
  '.ui-dialog-titlebar-close, .ui-growl-icon-close, .ui-messages-close, [aria-label="Close"], [aria-label="Fechar"], .btn-close, button.close';
export const BOTAO_OK = /^\s*(ok|fechar|close|×|x)\s*$/i;

// ---------- Menus ----------
// Cada tela tem caminhos possíveis, tentados na ordem; cada caminho é a sequência de cliques.
// Na barra da CRDC: GESTÃO DE DUPLICATAS | OPERAÇÕES PENDENTES | FORMALIZAÇÃO | ...
export const MENU_DUPLICATAS = [[/^\s*gest[aã]o de duplicatas\s*$/i]];
export const MENU_TERMOS = [[/^\s*formaliza[cç][aã]o\s*$/i], [/^\s*termos\s*$/i, /^\s*formaliza[cç][aã]o\s*$/i]];

// Botões que o app nunca pode clicar (assinam, apagam ou mudam algo no portal).
// Em Gestão de Duplicatas há CANCELAR COMPRA, COMPRAR DUPLICATA, REJEITAR DUPLICATA, APROVAR/REJEITAR GARANTIA,
// ENVIAR PARA CUSTODIANTE, REGISTRAR ATIVO e CANCELAR REGISTRO.
export const NUNCA_CLICAR =
  /assinar|nova assinatura|excluir|cancelar|aprovar|recusar|rejeitar|remover|apagar|enviar|sair|desfazer|liquidar|baixar t[ií]tulo|compra|registrar|protocolar|editar|alterar/i;

// ---------- Filtro por data ----------
// "Filtros" é um painel do PrimeFaces que começa fechado. Ele abre pelo "+" ao lado do título;
// clicar no título não abre. Dentro dele: Data: (tipo de data, fica o que já vem marcado), De:, Até:, Filtrar.
export const BOTAO_FILTROS = /^\s*filtros?\s*$/i;
export const TITULO_PAINEL = ".ui-panel-titlebar, .ui-fieldset-legend";
export const ABRIR_PAINEL = ".ui-panel-titlebar-icon, .ui-fieldset-toggler";
export const BOTAO_FILTRAR = /^\s*filtrar\s*$/i;
// Campos "de" e "até": primeiro pelos rótulos (DE / ATÉ); se não achar, os dois primeiros
// campos de data visíveis. Cada item da lista é uma tentativa, na ordem.
export const ROTULOS_DATA_DE = ["de", "data de", "data inicial", "periodo de", "inicio"];
export const ROTULOS_DATA_ATE = ["ate", "data ate", "data final", "periodo ate", "fim"];
export const CAMPOS_DATA = [
  'input.hasDatepicker, .ui-calendar input[type="text"], input.ui-datepicker-input, .p-datepicker input, .p-calendar input, input[type="date"]',
  'input[id*="data" i], input[name*="data" i]',
];
// Se o app pegar os campos errados, coloque aqui o seletor exato de cada um (ex.: "#formFiltro\\:dataInicio_input").
export const CAMPO_DATA_DE = "";
export const CAMPO_DATA_ATE = "";
// Formato da data; a hora (00:00:00 / 23:59:59) é acrescentada quando o campo usa hora.
export const FORMATO_DATA = "dd/MM/yyyy";
export const CALENDARIO = ".ui-datepicker, .p-datepicker";
export const CALENDARIO_ANTERIOR = ".ui-datepicker-prev, .p-datepicker-prev";
export const CALENDARIO_PROXIMO = ".ui-datepicker-next, .p-datepicker-next";
export const BOTAO_DONE = /^\s*(done|conclu[ií]do|concluir|fechar|ok)\s*$/i;

// ---------- Resultado ----------
export interface Coluna {
  exatos: string[]; // nomes aceitos (sem ligar para acento, maiúscula e pontuação)
  contem: string; // se nenhum nome bater, aceita a coluna que contém este trecho
}
export const COLUNA_NFE: Coluna = {
  exatos: ["Nº NFE", "N° NFE", "Nº NF-e", "No NFE", "Número NFe", "Numero NFE", "Num NFE", "NFE", "NF-e"],
  contem: "nfe",
};
export const COLUNA_EMITENTE: Coluna = {
  exatos: ["Emitente", "Nome do Emitente", "Nome Emitente"],
  contem: "emitente",
};
export const PAGINA_SEGUINTE =
  '.ui-paginator-next:not(.ui-state-disabled), .p-paginator-next:not(.p-disabled):not([disabled])';
export const LINHAS_POR_PAGINA = "select.ui-paginator-rpp-options, .p-paginator-rpp-options select";
export const TEXTO_SEM_RESULTADO = /nenhum (registro|resultado|t[ií]tulo|termo)|n[aã]o (h[aá] (registros|resultados)|foram encontrad)/i;

// ---------- Downloads (procurados dentro da linha da tabela) ----------
// Texto, título ou descrição do botão. O PDF/A é o PDF assinado.
export const LINK_PDF_A = /pdf\s*[/-]?\s*a\b|assinad/i;
export const LINK_XML = /\bxml\b/i;

// ---------- Tempos (milissegundos) ----------
export const TEMPO_PADRAO = 30_000;
export const TEMPO_AJAX = 60_000;
export const TEMPO_DOWNLOAD = 60_000;
export const TEMPO_LOGIN = 60_000;
export const TEMPO_INFO = 4_000;
