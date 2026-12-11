// Formatos trocados entre a tela (navegador) e o servidor.
import type { Cedente } from "./cruzamento.ts";
import type { Janela } from "./periodos.ts";

export type Tela = "duplicatas" | "termos";

export interface ArquivoBaixado {
  nome: string;
  tipo: string;
  base64: string;
  bytes: number;
}

export interface PedidoLote {
  administradora: string;
  fundo: string;
  tela: Tela;
  janelas: Janela[]; // dias que faltam, na ordem
  documentos?: string[]; // NU_DOCUMENTO ainda não encontrados (duplicatas)
  cedentes?: Cedente[]; // cedentes da amostra (termos)
  ignorar?: string[]; // linhas já baixadas em rodadas anteriores
}

export interface Achado {
  tela: Tela;
  janela: Janela;
  assinatura: string; // identifica a linha do portal
  chavePortal: string; // Nº NFE ou Emitente, como aparece no portal
  documentos?: string[]; // NU_DOCUMENTO da amostra que bateram (duplicatas)
  cedente?: string; // cedente da amostra que bateu (termos)
  criterio?: string;
  linha: Record<string, string>; // a linha inteira do portal
  arquivos: ArquivoBaixado[];
  observacao: string;
}

export interface ResultadoJanela {
  janela: Janela;
  linhas: number; // linhas que o portal mostrou
  achados: number;
  erro?: string;
  print?: string;
}

export interface ErroLote {
  etapa: string;
  mensagem: string;
  print?: string;
}

export interface RespostaLote {
  janelasConcluidas: ResultadoJanela[];
  achados: Achado[];
  fundoEscolhido?: string;
  erro?: ErroLote; // erro que parou a rodada
  log: string[];
}
