# Painel de Entrada de Notas Fiscais (XML → ERP)

## Sobre o projeto
O **Painel de Entrada de Notas Fiscais (XML → ERP)** resolve um problema concreto da empresa: existe uma pasta compartilhada na rede com todos os XMLs de NF-e emitidos para o CNPJ, mas ninguém tem uma visão consolidada de quais notas ainda não tiveram entrada no ERP. Um agente local (`nfe-local-agent`), mantido pelo TI e rodando dentro da rede, lê a pasta compartilhada e envia os XMLs para Edge Functions do Supabase. Elas validam se a nota é destinada ao CNPJ da empresa, evitam duplicidade pela chave de acesso e extraem cabeçalho, fornecedor, itens e impostos. Também localizam o padrão `Pedido de compra: XX/XXXXXX` por regex em todo o XML; se o padrão não for encontrado, a coluna mostra **Não OK**. O painel web, construído no Lovable, é acessado por todos os departamentos, inclusive o recebimento, com vários usuários simultâneos. Ele exibe as notas de forma clean, com as colunas **Fornecedor**, **Pedido de compra localizado**, **Impostos** e **Chegou** (OK / Não OK). Esta Fase 1 cobre a importação dos XMLs e o painel com as colunas já criadas. A validação via ODBC com o ERP, que também passará pelo agente local, e a permissão de efetivar a entrada (papel `entry_approver`) ficam para fases futuras.

## Antes de tudo
> ⚠️ **LEIA `SKILL.md` ANTES DE ESCREVER QUALQUER CÓDIGO OU CRIAR QUALQUER TABELA.**
>
> O `SKILL.md` é o guia operacional de como construir **este** sistema específico. Ele define:
> - as regras de negócio (regex do pedido de compra, filtro por CNPJ, deduplicação);
> - a divisão entre o agente local e o Supabase;
> - os papéis de acesso (`viewer`, `receiving`, `admin`, `entry_approver`);
> - o que é Fase 1 e o que é futuro (ODBC).
>
> Nada deve ser implementado fora do que está descrito ali e nos documentos que ele referencia.

## Mapa de arquivos
| Arquivo | O que contém | Quando consultar |
|---|---|---|
| `SKILL.md` | Guia operacional: regras, convenções, ordem de construção e limites da Fase 1 | **Primeiro**, antes de tudo, e sempre que houver dúvida de escopo |
| `docs/PROCESSO.md` | Fluxo atual e futuro da entrada de NF (pasta compartilhada → agente → painel → ERP) | Para entender o processo de negócio que o sistema apoia |
| `docs/ESTRUTURA.md` | Estrutura canônica: nomes de tabelas, functions, rotas e papéis | Sempre que for nomear algo; os nomes daqui são oficiais |
| `docs/PRD.md` | Requisitos de produto: contexto, usuários, colunas de status, fases | Ao decidir *o que* construir e validar uma entrega |
| `docs/PRS.md` | Requisitos funcionais (RF-01 a RF-xx) e não funcionais detalhados | Ao implementar cada funcionalidade e escrever critérios de aceite |
| `db/schemas.sql` | SQL completo das 12 tabelas, com enums e RLS (`invoices`, `invoice_items`, `invoice_taxes`, `invoice_validations`, `local_agents` etc.) | No setup inicial (rodar no SQL Editor) e ao consultar colunas |
| `docs/PLANO.md` | Plano em fases: fundação → funcionalidades → polimento | Para saber a ordem de execução e o entregável de cada fase |
| `docs/FUNCTIONS.md` | Edge Functions (`agent-ingest-xml`, `agent-*` e outras) e RPCs, com autenticação por `x-agent-key` ou JWT | Ao criar o backend e ao desenvolver o `nfe-local-agent` |
| `docs/PAGINAS.md` | Rotas, componentes, badges (verde = OK, vermelho = Não OK, cinza = Aguardando) e permissões por papel | Ao construir cada tela no frontend |
| `docs/DEPARA.md` | Matriz de rastreabilidade tabela ↔ function ↔ página | Para verificar impacto de mudanças e garantir que nada ficou sem ligação |

## Primeiros passos no Lovable
> **Caminho recomendado.** Você é do TI, mas o painel é uma aplicação interna simples de listagem e status. O Lovable entrega a interface web mais rápido. Seu esforço técnico fica concentrado onde ele é indispensável: o agente local que lê a pasta e, no futuro, acessa o ODBC.

1. **Crie o projeto.** Acesse lovable.dev e crie o projeto "Painel de Entrada de Notas Fiscais". Para um único projeto, o plano Free basta para começar; o Pro custa R$95/mês, se precisar de mais créditos.
2. **Conecte o Supabase.** Use a integração nativa do Lovable (Supabase → Connect) e crie um projeto novo. O plano Free (500MB) comporta bem o volume de XMLs da Fase 1.
3. **Crie o banco.** No Supabase, abra **SQL Editor**, cole todo o conteúdo de `db/schemas.sql` e execute. Confira se as 12 tabelas foram criadas com RLS ativo.
4. **Configure a empresa e o primeiro usuário.**
   - Em `company_settings`, insira o CNPJ da empresa e a regex do pedido (`Pedido de compra:\s*\d{2}/\d{6}`).
   - Em Auth, crie o primeiro usuário e defina o papel `admin` em `profiles`.
5. **Envie o prompt inicial.** Anexe ou cole os documentos no Lovable e envie:
   ```
   Leia SKILL.md primeiro. Depois leia docs/ESTRUTURA.md, docs/PRD.md, docs/PAGINAS.md e docs/DEPARA.md.
   O banco já existe (db/schemas.sql executado). Execute a Fase 1 de docs/PLANO.md:
   login por convite, layout base e painel de notas pendentes com as colunas
   Fornecedor, Pedido de compra localizado, Impostos e Chegou (badges OK/Não OK).
   Use exatamente os nomes de tabelas e rotas da ESTRUTURA. Não implemente ODBC.
   ```
6. **Crie as Edge Functions.** Siga `docs/FUNCTIONS.md`, começando por `agent-ingest-xml`.
7. **Configure o agente local.**
   - Cadastre o agente em `local_agents` e gere a chave (`x-agent-key`).
   - Instale o `nfe-local-agent` na máquina com acesso à pasta compartilhada, seguindo `agente/LEIA-ME.md`.
   - Importe alguns XMLs reais e valide no painel.

## Primeiros passos no Claude Code
> Use este caminho somente se o time de TI preferir manter todo o código do painel no próprio repositório.

1. **Inicie o projeto.**
   - Crie o repositório (`mkdir painel-nfe && cd painel-nfe && git init`).
   - Copie para a raiz o `SKILL.md` e as pastas `docs/` e `db/`.
2. **Configure o Supabase CLI.**
   - Instale o CLI (`npm i -g supabase`) e execute `supabase login`.
   - Inicialize com `supabase init` e vincule com `supabase link --project-ref <ref>`.
3. **Configure as credenciais.**
   - Crie o `.env` com `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY`. A service role key é usada apenas nas Edge Functions e no setup, nunca no frontend.
   - Coloque o `.env` no `.gitignore`.
4. **Crie o banco.**
   - Copie `db/schemas.sql` para `supabase/migrations/0001_init.sql` e execute `supabase db push`. Outra opção é rodar o arquivo no SQL Editor.
5. **Aponte o Claude Code para o SKILL.md.** Rode `claude` na raiz do repositório e comece com:
   ```
   Leia SKILL.md antes de qualquer coisa e siga suas regras.
   Em seguida leia docs/ESTRUTURA.md, docs/PLANO.md e docs/FUNCTIONS.md.
   Implemente a Fase 1 do PLANO: Edge Functions agent-* e painel de notas com as colunas de status.
   Não implemente a integração ODBC.
   ```
6. **Publique as functions e teste o agente.**
   - Faça o deploy com `supabase functions deploy agent-ingest-xml` (repita para as demais).
   - Teste o `nfe-local-agent` apontando para a pasta compartilhada.
   - Confira o resultado com `docs/DEPARA.md` e com os critérios de aceite de `docs/PRS.md`.