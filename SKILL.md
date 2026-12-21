# SKILL.md — Painel de Entrada de Notas Fiscais (XML → ERP)

Guia operacional para a IA de desenvolvimento (Lovable) construir o **Painel de Entrada de Notas Fiscais**: XMLs de NF-e da pasta compartilhada → agente local `nfe-local-agent` → Supabase → painel web clean com as colunas **Fornecedor / Pedido de compra localizado / Impostos / Chegou**. A **Fase 1** entrega a importação de XML e o painel com as colunas criadas. A validação via ODBC com o ERP fica para depois.

## Convenções

- **Backend:** Supabase sempre. Usar Postgres com RLS em toda tabela e Auth com login por convite, sem cadastro aberto. O Storage guarda os XMLs originais. As Edge Functions (Deno) recebem os dados do agente. O Realtime atualiza a lista quando entram notas novas, já que há vários usuários simultâneos. O Cron (pg_cron) cuida de rotinas como marcar agente offline.
- **Caminho de build:** **Lovable + Supabase** para o painel (React + Tailwind + shadcn/ui gerados pelo Lovable). O motivo é que o painel será usado por todos os departamentos, inclusive o recebimento, e precisa sair rápido e limpo. O Lovable entrega isso com integração nativa ao Supabase.
- **Agente local:** o `nfe-local-agent` (Python/.NET) é mantido pelo responsável de TI, fora do Lovable. Ele existe porque o ODBC e a pasta compartilhada só são acessíveis na rede interna. Na Fase 1 ele só lê a pasta e envia os XMLs. Na fase futura ele também fará as consultas ODBC.
- **Nomenclatura:**
  - Banco em inglês snake_case: `invoices`, `invoice_validations`, `company_settings`.
  - Rotas em kebab-case: `/invoices`, `/import-logs`.
  - Edge Functions do agente usam o prefixo `agent-` (ex.: `agent-ingest-xml`).
- **Status das colunas de validação:** use exatamente os badges definidos em docs/PAGINAS.md: verde = OK, vermelho = Não OK, cinza = Aguardando/Não validado. Na Fase 1, Fornecedor, Impostos e Chegou ficam cinza (aguardando ERP). **Pedido de compra** já é calculado por regex.
- **Regex do pedido:** o padrão `Pedido de compra: XX/XXXXXX` fica em `company_settings.purchase_order_regex`. A busca percorre o XML inteiro (infCpl, xPed, observações). Se não encontrar, o status é Não OK.
- **Papéis (enum `user_role`):** `viewer`, `receiving`, `admin`, `entry_approver`. O papel `entry_approver` só será usado na fase futura de efetivar a entrada.
- **Automação:** Edge Functions + Cron. Não usar N8N nem Zapier.

## Ordem de implementação recomendada

1. **Schemas (PLANO Fase 1 — Fundação)**
   - Rodar `db/schemas.sql` inteiro no SQL Editor.
   - Conferir que as 12 tabelas existem com RLS habilitado.
   - Inserir a linha única de `company_settings` com o CNPJ da empresa e o regex do pedido.
2. **Auth**
   - Configurar login por convite e a criação de `profiles` com `role` e `is_active`.
   - Usuário com `is_active = false` é deslogado e vê "Conta desativada, procure o TI".
   - Montar o layout base com menu.
3. **Functions de ingestão (PLANO Fase 2 — Funcionalidades)**
   - Implementar `agent-ingest-xml` com autenticação por `x-agent-key`: a function calcula o SHA-256 da chave e compara com `local_agents.api_key_hash`, exigindo `is_active = true`.
   - Ordem de processamento do XML:
     1. Parse.
     2. Rejeitar se o CNPJ do destinatário for diferente de `company_cnpj` e registrar em `xml_import_logs`.
     3. Deduplicar por chave de acesso/hash.
     4. Gravar `invoices`, `invoice_items`, `invoice_taxes` e `suppliers`.
     5. Aplicar o regex e gravar em `invoice_validations`.
     6. Salvar o XML no Storage.
   - Depois implementar heartbeat/batches (`xml_import_batches`).
4. **Páginas**
   - Primeiro a lista de notas pendentes, com as 4 colunas de status, filtros e busca.
   - Depois o detalhe da nota (cabeçalho, itens, impostos, histórico em `invoice_events`).
   - Por fim os logs de importação e as telas de admin (usuários, agentes, configurações).
5. **Realtime**
   - Assinar `invoices` e `invoice_validations` para a lista atualizar sem refresh.
6. **Polimento (PLANO Fase 3)**
   - Estados vazio, erro e loading.
   - Paginação e responsividade.
   - `audit_logs` nas ações de admin.
   - Cron para marcar agente sem heartbeat.
7. **Futuro (fora da Fase 1)**
   - Validações ODBC pelo agente: Fornecedor, Impostos e Chegou.
   - Ação "Efetivar entrada" restrita a `entry_approver`.
   - Não antecipar essas partes.

## Como usar cada documento durante o desenvolvimento

- **docs/PRD.md:** leia no início de cada fase para confirmar o escopo. Se uma feature não estiver lá ou estiver marcada como futura (ODBC, efetivar entrada, notificações), não construa. Notificações estão fora: o painel é só web interna.
- **docs/PRS.md:** antes de implementar qualquer RF (RF-01 a RF-07+), leia o critério de aceite correspondente. Use-o como teste: RF-05 exige Não OK quando o regex não acha nada.
- **db/schemas.sql:** é a fonte única do banco. Antes de escrever qualquer query, insert ou componente, confira os nomes exatos de colunas, enums e constraints.
- **docs/PLANO.md:** consulte para saber em que fase você está e qual é o entregável de cada uma. Não comece a fase seguinte sem fechar o entregável atual.
- **docs/FUNCTIONS.md:** antes de criar ou alterar uma Edge Function, releia a seção dela: payload, autenticação (agente vs JWT), validações e respostas de erro. As marcadas [EXTENSÃO] seguem o mesmo padrão.
- **docs/PAGINAS.md:** antes de codar uma página, releia a seção dela: rota, papéis com acesso, colunas, filtros, badges e estados. Não invente colunas extras na lista.
- **docs/DEPARA.md:** antes de criar uma tabela, coluna, function ou rota nova, confira se já existe algo equivalente. Depois de cada etapa, valide que tabela → function → página bate com a matriz.
- **docs/PROCESSO.md (quando presente) / seção de papéis:** antes de aplicar permissões, confira o que cada papel pode ver e fazer. O `receiving` vê o status Chegou. Só `admin` gerencia agentes e configurações.

## Gates de qualidade

- [ ] Toda tabela nova ou alterada tem RLS habilitado e políticas por `role`, com o usuário `is_active`?
- [ ] As escritas de dados de nota acontecem só via Edge Function com service role, nunca direto do frontend?
- [ ] `agent-ingest-xml` rejeita chave de agente inválida ou inativa (401) e registra o motivo?
- [ ] Um XML de outro CNPJ é rejeitado e aparece em `xml_import_logs`?
- [ ] Reenviar o mesmo XML não duplica a nota (chave de acesso/hash)?
- [ ] O regex foi testado com XMLs reais da pasta compartilhada? Com pedido dá OK e número extraído, sem pedido dá Não OK.
- [ ] As colunas Fornecedor, Impostos e Chegou existem e aparecem como Aguardando (cinza) até a fase ODBC?
- [ ] A lista mostra só as notas pendentes de entrada, com filtros e busca funcionando?
- [ ] Os estados vazio, loading e erro estão implementados em toda página?
- [ ] O Realtime atualiza a lista para vários usuários simultâneos?
- [ ] Os nomes de tabelas, colunas, functions e rotas batem com docs/DEPARA.md e db/schemas.sql?
- [ ] O critério de aceite do RF correspondente em docs/PRS.md foi verificado?
- [ ] Os XMLs originais estão no Storage em bucket privado, com acesso por URL assinada?

## O que NÃO fazer

- Não usar outro banco ou backend (Firebase, MongoDB, SQLite no painel). Tudo fica no Supabase.
- Não tentar acessar ODBC ou a pasta de rede a partir do Lovable ou de Edge Functions. A nuvem não alcança a rede interna, e só o `nfe-local-agent` faz isso.
- Não implementar a validação ODBC nem o botão de efetivar entrada na Fase 1. As colunas existem, mas ficam como Aguardando.
- Não usar IA (GPT/Claude) para extrair o pedido de compra. A regra é regex/parsing, configurável em `company_settings`.
- Não fixar o CNPJ ou o regex no código. Eles devem ser lidos de `company_settings`.
- Não inventar tabelas ou colunas fora de `db/schemas.sql` sem atualizar o schema e o DEPARA.
- Não pular RLS "por enquanto". Também não expor a service role key no frontend nem no agente; o agente usa só `x-agent-key`.
- Não guardar a chave do agente em texto puro, só o hash SHA-256.
- Não misturar papéis: `viewer` não edita configurações, só `admin` gerencia usuários e agentes, e `entry_approver` fica reservado para a fase futura.
- Não criar cadastro público. O acesso é só por convite.
- Não adicionar notificações por WhatsApp ou e-mail. O escopo é só web interna.
- Não usar N8N nem Zapier.
- Não poluir a lista com colunas extras. O pedido foi uma visão clean com os dados da nota e as 4 colunas de status.