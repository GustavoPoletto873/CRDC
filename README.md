# Buscador CRDC

App web que busca, no portal da CRDC, as **duplicatas** e os **termos de formalização** dos fundos da
**Azumi** e da **Planner**, cruza com a amostra do fundo e devolve um ZIP com os PDF/A (assinados), os XML e
um relatório em Excel.

O app faz no portal o mesmo caminho feito hoje à mão:

1. Entra na CRDC com o **certificado digital A1** (.pfx/.p12) de acesso à CRDC. O certificado vai na própria
   conexão segura, como no navegador; não há usuário e senha.
2. **ALTERAR** (no topo, ao lado de SAIR) → janela *Alterar tipo de acesso* → filtra pelo NOME → clica em
   **ALTERAR** na linha do fundo. Fecha a mensagem **INFO**, se ela aparecer.
3. **Duplicatas:** *Gestão de Duplicatas* → *Filtros* → DE `dd/mm/aaaa 00:00:00` / ATÉ `dd/mm/aaaa 23:59:59`
   (um dia de cada vez, como hoje) → *Filtrar*. Cruza o **Nº NFE** da tabela com o **NU_DOCUMENTO** da amostra e baixa o **PDF/A** e o
   **XML**, quando houver.
4. **Termos:** *Formalização* → mesmo filtro por data. Cruza o **Emitente** com o **Nome do
   Cedente** da amostra e baixa o **PDF/A**.

## Por que Playwright

O portal é uma aplicação JSF (PrimeFaces), sem API pública. Chamar o servidor direto exigiria imitar o
`ViewState` e os pedidos AJAX do JSF, o que quebra a cada mudança. O Playwright controla um Chromium de
verdade e clica na tela como uma pessoa. Na Vercel, o Chromium vem do pacote `@sparticuz/chromium`, feito para
funções serverless.

## Como o app funciona

- **A amostra não sai do computador.** A planilha é lida no navegador. Para o servidor vão só a lista de
  NU_DOCUMENTO e de cedentes.
- **O trabalho é feito em rodadas.** Uma função da Vercel roda por no máximo 300 s e responde com até 4,5 MB.
  Por isso cada rodada entra no portal, percorre os dias enquanto houver tempo e devolve o que achou. A tela
  pede a rodada seguinte a partir do dia em que a anterior parou, sem baixar de novo o que já veio.
- **Os arquivos não ficam guardados no servidor.** Eles vão direto para o navegador, que monta o ZIP no fim.
- **Quando um passo falha, o app mostra um print da tela do portal.** Assim dá para ver onde parou.
- **O app só lê.** Ele nunca clica em botões que assinam, apagam ou mudam algo (ASSINAR, NOVA ASSINATURA,
  excluir, cancelar, SAIR…), mesmo que o botão cite "PDF/A". A lista fica em `NUNCA_CLICAR`, em
  [lib/crdc/seletores.ts](lib/crdc/seletores.ts).

## Certificado digital

A CRDC identifica quem entra pelo certificado de acesso emitido pela própria CRDC ("AC CRDC"), apresentado na
conexão. A extensão Web PKI do Chrome serve para **assinar** documentos, e o app não assina nada.

- Basta **um certificado** para Azumi e Planner: a janela *Alterar* mostra os fundos que ele pode acessar.
- O app abre o .pfx/.p12 com o `node-forge`, porque o arquivo da CRDC usa um formato antigo (RC2 de 40 bits)
  que o Node 24 não abre sozinho. Depois entrega o certificado e a chave ao Playwright (`clientCertificates`).
- O app avisa antes de abrir o navegador se faltar o certificado, se a senha estiver errada ou se ele estiver
  vencido. O titular e a validade aparecem ao clicar em **Carregar fundos**.
- Se um dia cada administradora tiver o seu certificado, use `CRDC_AZUMI_CERTIFICADO_PFX` / `_SENHA` e
  `CRDC_PLANNER_CERTIFICADO_PFX` / `_SENHA`. Eles têm prioridade sobre o certificado comum.

Para colocar o certificado na Vercel sem que o conteúdo apareça na tela (PowerShell, na pasta do projeto):

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\caminho\certificado.p12")) | npx vercel env add CRDC_CERTIFICADO_PFX production --sensitive
npx vercel env add CRDC_CERTIFICADO_SENHA production --sensitive   # digite a senha quando pedir
```

## Publicar na Vercel

1. Envie este repositório para o GitHub (já está ligado a `GustavoPoletto873/CRDC`).
2. Na Vercel: **Add New → Project** → importe o repositório. O framework (Next.js) é detectado sozinho.
3. Em **Settings → Environment Variables**, cadastre:

   | Variável | O que é |
   | --- | --- |
   | `APP_SENHA` | Senha para entrar no app. Passe só para quem vai usar. |
   | `APP_SEGREDO` | Texto aleatório com pelo menos 32 caracteres. Gere com `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
   | `CRDC_CERTIFICADO_PFX` | Certificado A1 de acesso à CRDC (.pfx/.p12) em base64 (veja *Certificado digital*) |
   | `CRDC_CERTIFICADO_SENHA` | Senha do certificado |

4. **Deploy.** As funções rodam em São Paulo (`gru1`, definido em `vercel.json`), perto da CRDC.

Para trocar uma senha ou renovar o certificado: altere a variável na Vercel e faça um novo deploy. Se trocar o `APP_SEGREDO`, quem
estiver com o app aberto precisa entrar de novo.

## Usar

1. Entre com a senha do app.
2. Escolha **Azumi** ou **Planner** (só muda o nome no relatório, a menos que cada uma tenha o seu certificado).
   Clique em **Carregar fundos** para ver a lista da janela *Alterar* da CRDC (`NOME — CNPJ — TIPO`), ou
   digite o nome ou o CNPJ do fundo. Se o mesmo nome aparecer mais de uma vez, escolha a linha com o CNPJ certo.
3. Envie a **amostra do fundo** (.xlsx, .xls ou .csv).
4. Informe o **período** e marque **Duplicatas** e/ou **Termos de formalização**.
5. Clique em **Iniciar busca** e acompanhe o andamento.
6. No fim, clique em **Baixar ZIP**. O ZIP tem as pastas `duplicatas/` e `termos/` e o `relatorio.xlsx`,
   com as abas Resumo, Duplicatas, Termos e Dias.

### Colunas aceitas na amostra

O app procura o cabeçalho nas 30 primeiras linhas de cada aba, sem ligar para acento e maiúscula.

| Informação | Nomes aceitos |
| --- | --- |
| Documento (obrigatório para duplicatas) | `NU_DOCUMENTO`, `Número Documento`, `Nº Documento`, `NR_DOCUMENTO`, `Documento`… |
| Cedente (obrigatório para termos) | `Nome do Cedente`, `NOME_CEDENTE`, `NM_CEDENTE`, `Razão Social Cedente`, `Cedente`… |
| CNPJ do cedente (opcional, ajuda no cruzamento) | `CNPJ Cedente`, `CPF_CNPJ_CEDENTE`, `Documento Cedente`… |

A lista completa fica em [lib/amostra.ts](lib/amostra.ts).

### Regras de cruzamento

- **NU_DOCUMENTO × Nº NFE:** compara só os números, sem zeros à esquerda. Se o documento tiver parcela
  (`12345/1`, `12345-01`), vale o número antes da barra ou do hífen.
- **Emitente × Nome do Cedente:**
  - primeiro pelo CNPJ, se aparecer nos dois;
  - depois pelo nome, sem acentos, pontuação e LTDA / ME / EPP / EIRELI / S.A.;
  - por último aceita um nome cortado na tela, como `EMPRESA X COMERCIO DE ALIM...`. Esse caso sai marcado
    **"conferir"** no relatório.

As regras ficam em [lib/crdc/cruzamento.ts](lib/crdc/cruzamento.ts).

## Primeira execução: calibrar com o portal de verdade

O fluxo foi testado contra um **portal simulado** ([tests/portal-simulado/index.html](tests/portal-simulado/index.html)),
montado a partir da descrição do processo e dos prints do guia da CRDC, e servido por HTTPS exigindo certificado
de cliente. Ele não foi testado contra a CRDC. Na primeira execução real, algum passo pode
não achar um botão ou campo. Quando isso acontecer:

1. Teste primeiro no computador, só com leitura:
   `npm run testar:certificado -- --portal` entra na CRDC e lista a janela *Alterar*, sem trocar nada.
2. Veja a mensagem e clique em **ver a tela do portal** para abrir o print.
3. Ajuste o seletor em [lib/crdc/seletores.ts](lib/crdc/seletores.ts). Todos os textos e seletores da tela
   ficam nesse arquivo: botões, menus, campos de data, nomes de coluna e botões de download.
4. Para ver o navegador trabalhando, rode no computador com `CRDC_NAVEGADOR_VISIVEL=1` (veja abaixo).
5. Para descobrir o seletor exato de um elemento, abra o portal no Chrome (com o certificado instalado),
   clique com o botão direito no elemento e use **Inspecionar**.

## Rodar no computador

```bash
npm install
copy .env.example .env.local      # e preencha os valores
npm run testar:certificado          # confere o arquivo e a senha do certificado
npm run testar:certificado -- --portal   # entra na CRDC e lista os fundos (só leitura)
npm run dev                       # http://localhost:3000
```

No computador, use `CRDC_CERTIFICADO_ARQUIVO` (caminho do .p12) em vez de `CRDC_CERTIFICADO_PFX`. O app usa o
Google Chrome instalado, ou o navegador indicado em `CHROMIUM_PATH`.

## Testes

```bash
npm test               # cruzamento, períodos, amostra, escolha do fundo e certificado
npm run test:portal    # fluxo completo no portal simulado, com HTTPS e certificado de cliente
npm run typecheck
```

## Limites e cuidados

- **Bloqueio de IP** na CRDC impede a automação na Vercel. Se a CRDC só
  aceitar IPs cadastrados, a Vercel não tem IP fixo nos planos comuns.
- **Cada rodada abre uma sessão nova com o certificado.** Se a CRDC derrubar a sessão quando o mesmo
  certificado entra em outro lugar, evite usar o portal com ele enquanto o app roda. Não rode duas buscas ao mesmo tempo com a mesma
  administradora.
- **Dados de clientes:** as duplicatas, NF-e e termos passam pela função da Vercel a caminho do navegador e
  não são guardados. O certificado da CRDC e a senha dele ficam nas variáveis de ambiente da Vercel (marcadas como sensíveis). Confirme com a TI/heads se
  hospedar o app numa conta Vercel está de acordo com a política da empresa.
- **Cada rodada começa abrindo o portal e escolhendo o fundo.** Um mês inteiro, dia a dia, leva algumas rodadas. Se a CRDC
  permitir, *Dias por busca* = 7, 15 ou 30 deixa a busca bem mais rápida.

## Estrutura

```
app/                  telas (Next.js) e rotas da API
  api/buscar          uma rodada de busca (Playwright)
  api/fundos          lista os fundos da janela "Alterar"
  api/entrar          login do app
lib/crdc/             automação do portal e regras de negócio
  seletores.ts        ← tudo que depende da tela da CRDC
  certificado.ts      abre o .pfx/.p12 e lê as variáveis do certificado
  fundos.ts           escolha do fundo na tabela NOME | CPF/CNPJ | TIPO
  portal.ts           passos no portal (entrada, fundo, INFO, menus, filtro, tabela, downloads)
  lote.ts             rodada de busca com limite de tempo e de tamanho
  cruzamento.ts       NU_DOCUMENTO × Nº NFE e Emitente × Cedente
lib/amostra.ts        leitura da amostra (no navegador)
lib/pacote.ts         ZIP + relatório (no navegador)
proxy.ts              exige login em todas as páginas e APIs
scripts/              testar-certificado.ts (teste real, só leitura)
tests/                testes e portal simulado (certificados fictícios feitos na hora)
```
