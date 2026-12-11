// Divisão do período em buscas. A CRDC aceita no máximo 30 dias por filtro;
// o padrão é ir dia a dia, como é feito hoje à mão.

/** Datas no formato ISO (aaaa-mm-dd). */
export interface Janela {
  de: string;
  ate: string;
}

export const MAXIMO_DIAS_POR_BUSCA = 30;
export const MAXIMO_DIAS_NO_PERIODO = 400;

const UM_DIA = 86_400_000;

function paraDia(iso: string): number {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!partes) throw new Error(`Data inválida: "${iso}". Use o formato aaaa-mm-dd.`);
  const [ano, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  const tempo = Date.UTC(ano, mes - 1, dia);
  const conferida = new Date(tempo);
  if (conferida.getUTCMonth() !== mes - 1 || conferida.getUTCDate() !== dia) throw new Error(`Data inválida: "${iso}".`);
  return tempo;
}

function paraIso(tempo: number): string {
  return new Date(tempo).toISOString().slice(0, 10);
}

export function dividirPeriodo(de: string, ate: string, diasPorBusca = 1): Janela[] {
  const inicio = paraDia(de);
  const fim = paraDia(ate);
  if (fim < inicio) throw new Error("A data final é anterior à data inicial.");
  if (!Number.isInteger(diasPorBusca) || diasPorBusca < 1 || diasPorBusca > MAXIMO_DIAS_POR_BUSCA) {
    throw new Error(`Dias por busca precisa ficar entre 1 e ${MAXIMO_DIAS_POR_BUSCA} (limite da CRDC).`);
  }
  const totalDias = (fim - inicio) / UM_DIA + 1;
  if (totalDias > MAXIMO_DIAS_NO_PERIODO) {
    throw new Error(`O período tem ${totalDias} dias. Busque no máximo ${MAXIMO_DIAS_NO_PERIODO} dias de cada vez.`);
  }
  const janelas: Janela[] = [];
  for (let atual = inicio; atual <= fim; ) {
    const ultimo = Math.min(atual + (diasPorBusca - 1) * UM_DIA, fim);
    janelas.push({ de: paraIso(atual), ate: paraIso(ultimo) });
    atual = ultimo + UM_DIA;
  }
  return janelas;
}

/** "2026-09-15" vira "15/09/2026" (ou o formato pedido, com dd, MM e yyyy). */
export function formatarData(iso: string, formato = "dd/MM/yyyy"): string {
  const [ano, mes, dia] = iso.split("-");
  return formato.replace("yyyy", ano).replace("MM", mes).replace("dd", dia);
}

export function rotulo(janela: Janela): string {
  return janela.de === janela.ate
    ? formatarData(janela.de)
    : `${formatarData(janela.de)} a ${formatarData(janela.ate)}`;
}

export function mesmaJanela(a: Janela, b: Janela): boolean {
  return a.de === b.de && a.ate === b.ate;
}
