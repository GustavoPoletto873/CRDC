// Tudo o que depende de como a tela da CRDC está montada fica neste arquivo.
// Se a CRDC mudar a tela, ou se algum passo falhar na primeira execução,
// é aqui que se ajusta (veja "Calibrar" no README).

export const URL_PORTAL =
  process.env.CRDC_URL || "https://plataforma.crdc.com.br:8443/portal/comum/consulta/operacao/operacoes.jsf";

// ---------- Login ----------
export const LOGIN_USUARIO = 'input[type="text"], input[type="email"], input:not([type])';
export const LOGIN_SENHA = 'input[type="password"]';
export const BOTAO_ENTRAR = /^\s*(entrar|acessar|login|logar|conectar)\s*$/i;
export const MENSAGENS_ERRO =
  ".ui-messages-error, .ui-message-error, .ui-growl-item-container.ui-state-error, .alert-danger, .mensagem-erro";

// ---------- Troca de fundo ----------
// "Alterar" no topo abre a janela; "Alterar" dentro da janela confirma o fundo.
export const BOTAO_ALTERAR = /^\s*alterar\s*$/i;
export const JANELAS = '.ui-dialog, [role="dialog"], .modal-dialog';
export const LISTAS_SUSPENSAS = ".ui-selectonemenu, .p-dropdown, .p-select";
export const ITENS_LISTA_SUSPENSA =
  ".ui-selectonemenu-items li, .ui-selectonemenu-item, .p-dropdown-item, .p-select-option, [role='option']";
export const SUGESTOES_AUTOCOMPLETAR = ".ui-autocomplete-panel li, .ui-autocomplete-item, .p-autocomplete-item, [role='option']";

// ---------- Mensagem "INFO" (nem sempre aparece) ----------
export const CAIXAS_MENSAGEM =
  '.ui-dialog, [role="dialog"], [role="alertdialog"], .ui-growl-item-container, .ui-messages-info, .ui-message-info, .modal';
export const TEXTO_INFO = /\binfo\b/i;
export const BOTOES_FECHAR_MENSAGEM =
  '.ui-dialog-titlebar-close, .ui-growl-icon-close, .ui-messages-close, [aria-label="Close"], [aria-label="Fechar"], .btn-close, button.close';
export const BOTAO_OK = /^\s*(ok|fechar|close|×|x)\s*$/i;

// ---------- Menus ----------
// Cada item é um passo do menu. Se o primeiro não existir, o app tenta direto o seguinte.
export const MENU_DUPLICATAS = [/^\s*gest[aã]o de duplicatas\s*$/i];
export const MENU_TERMOS = [/^\s*termos\s*$/i, /^\s*formaliza[cç][aã]o\s*$/i];

// ---------- Filtro por data ----------
export const BOTAO_FILTROS = /^\s*filtros?\s*$/i;
export const BOTAO_FILTRAR = /^\s*filtrar\s*$/i;
// Campos "de" e "até": o app usa os dois primeiros campos de data visíveis.
// Cada item da lista é uma tentativa, na ordem.
export const CAMPOS_DATA = [
  'input.hasDatepicker, .ui-calendar input[type="text"], input.ui-datepicker-input, .p-datepicker input, .p-calendar input, input[type="date"]',
  'input[id*="data" i], input[name*="data" i]',
];
// Se o app pegar os campos errados, coloque aqui o seletor exato de cada um (ex.: "#formFiltro\\:dataInicio_input").
export const CAMPO_DATA_DE = "";
export const CAMPO_DATA_ATE = "";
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
