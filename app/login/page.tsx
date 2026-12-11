"use client";

import { useState, type FormEvent } from "react";

export default function Login() {
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function entrar(evento: FormEvent) {
    evento.preventDefault();
    setEnviando(true);
    setErro("");
    try {
      const resposta = await fetch("/api/entrar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ senha }),
      });
      const dados = (await resposta.json().catch(() => ({}))) as { erro?: string };
      if (!resposta.ok) throw new Error(dados.erro ?? "Não consegui entrar.");
      window.location.href = "/";
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      setEnviando(false);
    }
  }

  return (
    <main className="login">
      <form className="cartao" onSubmit={entrar}>
        <h1>Buscador CRDC</h1>
        <p className="sutil">Duplicatas e termos de formalização · Azumi e Planner</p>
        <label>
          Senha do app
          <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoFocus required />
        </label>
        {erro && <p className="erro">{erro}</p>}
        <button type="submit" className="primario" disabled={enviando || !senha}>
          {enviando ? "Entrando…" : "Entrar"}
        </button>
      </form>
    </main>
  );
}
