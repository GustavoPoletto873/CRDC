"use client";

import { useRef, useState, type ChangeEvent } from "react";

import { lerAmostra, type Amostra } from "@/lib/amostra.ts";
import { ADMINISTRADORAS, type Administradora } from "@/lib/crdc/acesso.ts";
import { dividirPeriodo, mesmaJanela, rotulo, type Janela } from "@/lib/crdc/periodos.ts";
import type { Achado, ErroLote, RespostaLote, ResultadoJanela, Tela } from "@/lib/crdc/tipos.ts";
import { montarRelatorio, montarZip, nomeDoZip, type Execucao } from "@/lib/pacote.ts";
import * as XLSX from "xlsx";

const NOME_TELA: Record<Tela, string> = { duplicatas: "Duplicatas", termos: "Termos de formalização" };
const ETAPAS_FATAIS = new Set(["login", "fundo"]); // não adianta tentar de novo

interface Aviso {
  titulo: string;
  mensagem: string;
  print?: string;
}

type Dia = ResultadoJanela & { tela: Tela };

function mensagem(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function lerJson<T>(resposta: Response): Promise<T> {
  if (resposta.status === 401) {
    window.location.href = "/login";
    throw new Error("Sua sessão terminou. Entre de novo.");
  }
  const texto = await resposta.text();
  let dados: unknown;
  try {
    dados = JSON.parse(texto);
  } catch {
    if (resposta.status === 504) throw new Error("O servidor passou do tempo limite.");
    const trecho = texto.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
    throw new Error(`Resposta inesperada do servidor (código ${resposta.status})${trecho ? `: ${trecho}` : "."}`);
  }
  if (!resposta.ok) throw new Error((dados as { erro?: string }).erro ?? `Erro ${resposta.status}.`);
  return dados as T;
}

function baixarArquivo(conteudo: Blob, nome: string) {
  const url = URL.createObjectURL(conteudo);
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export default function Inicio() {
  const [administradora, setAdministradora] = useState<Administradora>("azumi");
  const [fundo, setFundo] = useState("");
  const [fundos, setFundos] = useState<string[]>([]);
  const [carregandoFundos, setCarregandoFundos] = useState(false);
  const [erroFundos, setErroFundos] = useState<Aviso | null>(null);
  const [certificado, setCertificado] = useState("");
  const [amostra, setAmostra] = useState<Amostra | null>(null);
  const [erroAmostra, setErroAmostra] = useState("");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [diasPorBusca, setDiasPorBusca] = useState(1);
  const [telasMarcadas, setTelasMarcadas] = useState<Record<Tela, boolean>>({ duplicatas: true, termos: true });
  const [erroFormulario, setErroFormulario] = useState("");

  const [rodando, setRodando] = useState(false);
  const [iniciado, setIniciado] = useState(false);
  const [progresso, setProgresso] = useState<Partial<Record<Tela, { feitos: number; total: number }>>>({});
  const [achados, setAchados] = useState<Achado[]>([]);
  const [dias, setDias] = useState<Dia[]>([]);
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [registro, setRegistro] = useState<string[]>([]);
  const [printAberto, setPrintAberto] = useState<string | null>(null);
  const [gerandoZip, setGerandoZip] = useState(false);
  const parar = useRef(false);
  const execucao = useRef<Omit<Execucao, "achados" | "dias"> | null>(null);

  const anotar = (linha: string) => setRegistro((r) => [...r, linha]);
  const avisar = (aviso: Aviso) => setAvisos((a) => [...a, aviso]);

  async function escolherAmostra(evento: ChangeEvent<HTMLInputElement>) {
    const arquivo = evento.target.files?.[0];
    setAmostra(null);
    setErroAmostra("");
    if (!arquivo) return;
    try {
      setAmostra(await lerAmostra(arquivo));
    } catch (e) {
      setErroAmostra(mensagem(e));
    }
  }

  async function carregarFundos() {
    setCarregandoFundos(true);
    setErroFundos(null);
    try {
      const resposta = await fetch("/api/fundos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ administradora }),
      });
      const dados = await lerJson<{ fundos: string[]; certificado?: string; erro?: ErroLote }>(resposta);
      setFundos(dados.fundos);
      setCertificado(dados.certificado ?? "");
      if (dados.erro) setErroFundos({ titulo: "Carregar fundos", mensagem: dados.erro.mensagem, print: dados.erro.print });
      else if (!dados.fundos.length) {
        setErroFundos({ titulo: "Carregar fundos", mensagem: "Entrei no portal, mas não consegui ler a lista. Digite o nome do fundo." });
      }
    } catch (e) {
      setErroFundos({ titulo: "Carregar fundos", mensagem: mensagem(e) });
    } finally {
      setCarregandoFundos(false);
    }
  }

  async function executar() {
    setErroFormulario("");
    const telas = (Object.keys(telasMarcadas) as Tela[]).filter((t) => telasMarcadas[t]);
    let janelas: Janela[];
    try {
      if (!fundo.trim()) throw new Error("Informe o fundo.");
      if (!amostra) throw new Error("Envie a amostra do fundo.");
      if (!de || !ate) throw new Error("Informe o período (de / até).");
      if (!telas.length) throw new Error("Marque Duplicatas, Termos ou os dois.");
      if (telas.includes("duplicatas") && !amostra.documentos.length) throw new Error("A amostra não tem NU_DOCUMENTO para as duplicatas.");
      if (telas.includes("termos") && !amostra.cedentes.length) throw new Error("A amostra não tem Nome do Cedente para os termos.");
      janelas = dividirPeriodo(de, ate, diasPorBusca);
    } catch (e) {
      setErroFormulario(mensagem(e));
      return;
    }

    parar.current = false;
    execucao.current = { administradora: ADMINISTRADORAS[administradora], fundo: fundo.trim(), de, ate, telas, amostra };
    setRodando(true);
    setIniciado(true);
    setAchados([]);
    setDias([]);
    setAvisos([]);
    setRegistro([]);
    setProgresso(Object.fromEntries(telas.map((t) => [t, { feitos: 0, total: janelas.length }])));

    const todos: Achado[] = [];
    let interromper = false;
    for (const tela of telas) {
      if (parar.current || interromper) break;
      let faltam = [...janelas];
      let pendentes = [...amostra.documentos];
      const ignorar: string[] = [];
      let semAvanco = 0;
      anotar(`— ${NOME_TELA[tela]}: ${janelas.length} busca(s) —`);

      while (faltam.length && !parar.current) {
        if (tela === "duplicatas" && !pendentes.length) {
          anotar("Todos os NU_DOCUMENTO da amostra foram encontrados.");
          break;
        }
        anotar(`Rodada a partir de ${rotulo(faltam[0])} (${faltam.length} busca(s) faltando)`);
        let dados: RespostaLote;
        try {
          const resposta = await fetch("/api/buscar", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              administradora,
              fundo: fundo.trim(),
              tela,
              janelas: faltam,
              documentos: tela === "duplicatas" ? pendentes : undefined,
              cedentes: tela === "termos" ? amostra.cedentes : undefined,
              ignorar,
            }),
          });
          dados = await lerJson<RespostaLote>(resposta);
        } catch (e) {
          avisar({ titulo: NOME_TELA[tela], mensagem: mensagem(e) });
          if (++semAvanco >= 3) {
            anotar("Três rodadas seguidas sem avançar. Parei esta busca.");
            break;
          }
          continue;
        }

        dados.log.forEach(anotar);
        for (const achado of dados.achados) {
          ignorar.push(achado.assinatura);
          todos.push(achado);
        }
        faltam = faltam.filter((j) => !dados.janelasConcluidas.some((c) => mesmaJanela(c.janela, j)));
        // Um NU_DOCUMENTO sai da lista quando o dia em que foi achado termina por completo.
        const achadosDeDiasFechados = todos.filter((a) => a.tela === "duplicatas" && !faltam.some((j) => mesmaJanela(j, a.janela)));
        const encontrados = new Set(achadosDeDiasFechados.flatMap((a) => a.documentos ?? []));
        pendentes = amostra.documentos.filter((d) => !encontrados.has(d));

        const novosDias = dados.janelasConcluidas.map((d) => ({ ...d, tela }));
        for (const d of novosDias) {
          if (d.erro) avisar({ titulo: `${NOME_TELA[tela]} · ${rotulo(d.janela)}`, mensagem: d.erro, print: d.print });
        }
        if (dados.erro) avisar({ titulo: `${NOME_TELA[tela]} · ${dados.erro.etapa}`, mensagem: dados.erro.mensagem, print: dados.erro.print });

        setAchados([...todos]);
        setDias((atual) => [...atual, ...novosDias]);
        setProgresso((p) => ({ ...p, [tela]: { feitos: janelas.length - faltam.length, total: janelas.length } }));

        if (dados.erro && ETAPAS_FATAIS.has(dados.erro.etapa)) {
          anotar("Parei: esse erro não se resolve tentando de novo.");
          interromper = true;
          break;
        }
        semAvanco = dados.janelasConcluidas.length || dados.achados.length ? 0 : semAvanco + 1;
        if (semAvanco >= 3) {
          anotar("Três rodadas seguidas sem avançar. Parei esta busca.");
          break;
        }
      }
    }
    anotar(parar.current ? "Busca interrompida." : "Busca terminada.");
    setRodando(false);
  }

  function execucaoAtual(): Execucao | null {
    return execucao.current ? { ...execucao.current, achados, dias } : null;
  }

  async function baixarZip() {
    const atual = execucaoAtual();
    if (!atual) return;
    setGerandoZip(true);
    try {
      baixarArquivo(await montarZip(atual), nomeDoZip(atual));
    } finally {
      setGerandoZip(false);
    }
  }

  function baixarRelatorio() {
    const atual = execucaoAtual();
    if (!atual) return;
    const conteudo = XLSX.write(montarRelatorio(atual), { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    baixarArquivo(new Blob([conteudo]), nomeDoZip(atual).replace(/\.zip$/, ".xlsx"));
  }

  async function sair() {
    await fetch("/api/entrar", { method: "DELETE" }).catch(() => {});
    window.location.href = "/login";
  }

  const totalArquivos = achados.reduce((n, a) => n + a.arquivos.length, 0);
  const documentosAchados = new Set(achados.flatMap((a) => a.documentos ?? [])).size;

  return (
    <main className="pagina">
      <header className="topo">
        <div>
          <h1>Buscador CRDC</h1>
          <p className="sutil">Duplicatas e termos de formalização · Azumi e Planner</p>
        </div>
        <button type="button" className="discreto" onClick={sair}>
          Sair
        </button>
      </header>

      <section className="cartao">
        <h2>1. O que buscar</h2>
        <div className="grade">
          <fieldset>
            <legend>Administradora</legend>
            <div className="opcoes">
              {(Object.keys(ADMINISTRADORAS) as Administradora[]).map((chave) => (
                <label key={chave} className="opcao">
                  <input
                    type="radio"
                    name="administradora"
                    checked={administradora === chave}
                    onChange={() => {
                      setAdministradora(chave);
                      setFundos([]);
                      setErroFundos(null);
                      setCertificado("");
                    }}
                    disabled={rodando}
                  />
                  {ADMINISTRADORAS[chave]}
                </label>
              ))}
            </div>
          </fieldset>

          <label className="largo">
            Fundo
            <div className="linha">
              <input
                list="lista-fundos"
                value={fundo}
                onChange={(e) => setFundo(e.target.value)}
                placeholder="Nome ou CNPJ do fundo, como aparece na CRDC"
                disabled={rodando}
              />
              <button type="button" onClick={carregarFundos} disabled={carregandoFundos || rodando}>
                {carregandoFundos ? "Entrando na CRDC…" : "Carregar fundos"}
              </button>
            </div>
            <datalist id="lista-fundos">
              {fundos.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
            {certificado && <span className="sutil">Certificado: {certificado}</span>}
            {fundos.length > 0 && (
              <span className="sutil">
                {fundos.length} opção(ões) na janela “Alterar” da CRDC. Comece a digitar para escolher; se o mesmo nome aparecer
                mais de uma vez, escolha a linha com o CNPJ certo.
              </span>
            )}
            {erroFundos && (
              <span className="erro">
                {erroFundos.mensagem}
                {erroFundos.print && (
                  <button type="button" className="discreto" onClick={() => setPrintAberto(erroFundos.print!)}>
                    ver a tela do portal
                  </button>
                )}
              </span>
            )}
          </label>

          <label className="largo">
            Amostra do fundo (Excel ou CSV)
            <input type="file" accept=".xlsx,.xls,.csv,.txt" onChange={escolherAmostra} disabled={rodando} />
            {erroAmostra && <span className="erro">{erroAmostra}</span>}
            {amostra && (
              <span className="sutil">
                Aba “{amostra.aba}”, {amostra.linhas} linha(s): {amostra.documentos.length} NU_DOCUMENTO
                {amostra.colunas.documento ? ` (coluna “${amostra.colunas.documento}”)` : ""} e {amostra.cedentes.length} cedente(s)
                {amostra.colunas.cedente ? ` (coluna “${amostra.colunas.cedente}”)` : ""}.
                {amostra.avisos.map((a) => (
                  <span key={a} className="alerta">
                    {" "}
                    {a}
                  </span>
                ))}
              </span>
            )}
          </label>

          <label>
            De
            <input type="date" value={de} onChange={(e) => setDe(e.target.value)} disabled={rodando} />
          </label>
          <label>
            Até
            <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} disabled={rodando} />
          </label>
          <label>
            Dias por busca
            <select value={diasPorBusca} onChange={(e) => setDiasPorBusca(Number(e.target.value))} disabled={rodando}>
              <option value={1}>1 (um dia de cada vez)</option>
              <option value={7}>7</option>
              <option value={15}>15</option>
              <option value={30}>30 (limite da CRDC)</option>
            </select>
          </label>

          <fieldset>
            <legend>Buscar</legend>
            <div className="opcoes">
              {(Object.keys(NOME_TELA) as Tela[]).map((tela) => (
                <label key={tela} className="opcao">
                  <input
                    type="checkbox"
                    checked={telasMarcadas[tela]}
                    onChange={(e) => setTelasMarcadas((t) => ({ ...t, [tela]: e.target.checked }))}
                    disabled={rodando}
                  />
                  {NOME_TELA[tela]}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        {erroFormulario && <p className="erro">{erroFormulario}</p>}
        <div className="acoes">
          {rodando ? (
            <button type="button" onClick={() => (parar.current = true)}>
              Parar depois desta rodada
            </button>
          ) : (
            <button type="button" className="primario" onClick={executar}>
              Iniciar busca
            </button>
          )}
        </div>
      </section>

      {iniciado && (
        <section className="cartao">
          <h2>2. Andamento {rodando && <span className="girando" aria-label="trabalhando" />}</h2>
          {(Object.entries(progresso) as Array<[Tela, { feitos: number; total: number }]>).map(([tela, p]) => (
            <div key={tela} className="progresso">
              <span>
                {NOME_TELA[tela]}: {p.feitos} de {p.total} busca(s)
              </span>
              <progress value={p.feitos} max={p.total} />
            </div>
          ))}
          <p>
            {documentosAchados} NU_DOCUMENTO encontrado(s) · {achados.filter((a) => a.tela === "termos").length} termo(s) ·{" "}
            {totalArquivos} arquivo(s) baixado(s)
          </p>
          {avisos.length > 0 && (
            <ul className="avisos">
              {avisos.map((aviso, i) => (
                <li key={i}>
                  <strong>{aviso.titulo}:</strong> {aviso.mensagem}
                  {aviso.print && (
                    <button type="button" className="discreto" onClick={() => setPrintAberto(aviso.print!)}>
                      ver a tela do portal
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <details>
            <summary>Registro detalhado</summary>
            <pre className="registro">{registro.join("\n")}</pre>
          </details>
        </section>
      )}

      {iniciado && (achados.length > 0 || !rodando) && (
        <section className="cartao">
          <h2>3. Resultado</h2>
          <div className="acoes">
            <button type="button" className="primario" onClick={baixarZip} disabled={gerandoZip}>
              {gerandoZip ? "Montando o ZIP…" : "Baixar ZIP (arquivos + relatório)"}
            </button>
            <button type="button" onClick={baixarRelatorio}>
              Só o relatório (Excel)
            </button>
          </div>
          {achados.length > 0 ? (
            <div className="tabela">
              <table>
                <thead>
                  <tr>
                    <th>Tela</th>
                    <th>Dia</th>
                    <th>No portal</th>
                    <th>Na amostra</th>
                    <th>Arquivos</th>
                    <th>Observação</th>
                  </tr>
                </thead>
                <tbody>
                  {achados.map((a) => (
                    <tr key={a.assinatura}>
                      <td>{a.tela === "duplicatas" ? "Duplicata" : "Termo"}</td>
                      <td>{rotulo(a.janela)}</td>
                      <td>{a.chavePortal}</td>
                      <td>
                        {a.tela === "duplicatas" ? a.documentos?.join(", ") : a.cedente}
                        {a.criterio === "Nome parecido (conferir)" && <span className="alerta"> (conferir)</span>}
                      </td>
                      <td>{a.arquivos.map((f) => f.tipo.toUpperCase()).join(" + ") || "—"}</td>
                      <td>{a.observacao}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="sutil">Nada da amostra apareceu no período.</p>
          )}
        </section>
      )}

      {printAberto && (
        <div className="sobreposicao" role="dialog" aria-label="Tela do portal" onClick={() => setPrintAberto(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`data:image/jpeg;base64,${printAberto}`} alt="Tela do portal no momento do erro" />
          <span>Clique para fechar</span>
        </div>
      )}
    </main>
  );
}
