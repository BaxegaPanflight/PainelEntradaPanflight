# FUNCTIONS — Painel de Entrada de Notas Fiscais (XML → ERP)

Backend 100% Supabase. As Edge Functions rodam em Deno e gravam com **service role** depois de autenticar o chamador. Há dois tipos de chamador:

- **Agente local `nfe-local-agent`**: autentica pelo header `x-agent-key`. A function calcula o SHA-256 da chave recebida e compara com `local_agents.api_key_hash`, exigindo `is_active = true`.
- **Usuário do painel (Lovable)**: autentica pelo JWT do Supabase Auth. A function verifica `profiles.is_active` e o `role`.

As functions marcadas com **[EXTENSÃO]** não estavam detalhadas na ESTRUTURA. Foram adicionadas para cobrir regras de negócio do PROCESSO.

---

## Edge Functions

### Validação padrão das functions de agente (helper `authenticateAgent`)

Todas as functions `agent-*` começam pelo mesmo passo:

1. Lê o header `x-agent-key`.
2. Calcula `sha256(x-agent-key)`.
3. Busca em `local_agents` o registro com esse `api_key_hash` e `is_active = true`.

Se a chave estiver ausente ou não for encontrada, a function responde `401 { error: 'invalid_agent' }`.

**Publicação:** as functions `agent-*` não usam JWT; publique com `--no-verify-jwt`. As `admin-*` mantêm a verificação de JWT ligada.

---

### `agent-heartbeat`

**Propósito:** sinalizar que o agente está vivo e devolver a configuração da pasta compartilhada e do intervalo de varredura, que são editáveis pelo painel.

**Autenticação:** agente (`x-agent-key`).

**Input:**
```json
{ "hostname": "SRV-FISCAL01", "agent_version": "1.0.3" }
```

**Output (200):**
```json
{ "agent_id": "uuid", "watched_folder_path": "\\\\servidor\\xml_nfe", "agent_poll_interval_seconds": 60, "company_cnpj": "12345678000199", "server_time": "2026-01-10T12:00:00Z" }
```

**Regras:**
- Atualiza `last_heartbeat_at = now()`, `hostname` e `agent_version` em `local_agents`.
- Lê a única linha de `company_settings`. Se ela não existir, responde `503 settings_missing`.
- Atende à regra **"apenas XMLs da pasta compartilhada configurada são importados"**: a pasta vem sempre do painel, nunca fica fixa no agente.

---

### `agent-wait-scan`

**Propósito:** atender na hora o botão **Atualizar agora**. O agente só faz conexões de saída, então deixa esta consulta aberta entre uma leitura e outra.

**Autenticação:** agente.

**Input:** `wait_seconds` de 0 a 60; `scan_ok` (opcional) informa o resultado da leitura que acabou.
```json
{ "wait_seconds": 60, "scan_ok": true }
```

**Output:**
```json
{ "scan_requested": false }
```

**Regras:**
- Com `scan_ok`, a RPC `report_agent_scan` grava `scan_finished_at` e, se deu certo, `last_scan_at`.
- Atualiza `last_heartbeat_at`.
- Consulta `take_scan_request` a cada 3 segundos e responde assim que houver um pedido. Cada pedido é entregue uma vez.
- No painel, `request_scan()` registra o pedido e `get_scan_status()` informa a situação, para qualquer usuário ativo.

---

### `agent-start-batch`

**Propósito:** abrir um ciclo de varredura em `xml_import_batches`.

**Autenticação:** agente.

**Input:**
```json
{ "files_found": 37 }
```

**Output:**
```json
{ "batch_id": "uuid", "started_at": "..." }
```

**Regras:**
- Insere o batch com `agent_id` e `files_found` (inteiro ≥ 0).
- O agente só abre um batch quando há arquivo a enviar, e `files_found` é a quantidade desse lote (até 500).
- Se o agente ainda tiver um batch aberto (`finished_at IS NULL`) com mais de 1 hora, fecha esse batch automaticamente antes de abrir o novo.

---

### `agent-get-known-hashes`

**Propósito:** devolver os hashes de arquivos já processados, para o agente não reenviar XMLs.

**Autenticação:** agente.

**Input:**
```json
{ "hashes": ["sha256...", "sha256..."] }
```
- Opcional, até 5.000 hashes. Se omitido, devolve todos os hashes dos últimos 365 dias, de forma paginada via `?cursor=`.

**Output:**
```json
{ "known": ["sha256..."], "next_cursor": null }
```

**Regras:**
- Considera "conhecido" o `file_hash` presente em `xml_import_logs` com status `imported`, `duplicate` ou `rejected`.
- Arquivos com status `error` **não** entram como conhecidos. Assim, um XML corrompido corrigido depois na pasta é reenviado.

---

### `agent-ingest-xml`

**Propósito:** receber um XML da pasta compartilhada, validar, extrair os dados da NF-e (ou do evento), aplicar a regex do pedido de compra, armazenar o arquivo e registrar o log.

**Autenticação:** agente.

**Input:**
```json
{ "batch_id": "uuid", "file_name": "35250...-nfe.xml", "file_hash": "sha256 hex 64", "content_base64": "..." }
```
- Limite de 5 MB.

**Output:**
```json
{ "status": "imported|duplicate|rejected|error", "document_kind": "nfe|cancellation_event|correction_event|other", "access_key": "44 dígitos|null", "invoice_id": "uuid|null", "purchase_order_number": "12/345678|null", "reason": "texto|null" }
```

**Fluxo e regras de negócio:**

1. **Integridade do arquivo.** Recalcula o SHA-256 do conteúdo e compara com `file_hash`. Se divergir, o resultado é `error` com motivo "Hash divergente".
2. **Duplicidade por arquivo.** Se o `file_hash` já existe em `xml_import_logs` com status `imported`, o resultado é `duplicate`.
3. **Parse do XML.** Usa um parser DOM. Se o XML for inválido, o resultado é `error` com motivo "XML inválido" e o arquivo vai para `rejected/{file_hash}.xml`.
4. **Identificação do `document_kind`:**
   - `nfeProc`/`NFe` → `nfe`;
   - `procEventoNFe` com `tpEvento = 110111` → `cancellation_event`;
   - `tpEvento = 110110` → `correction_event`;
   - qualquer outro → `other`, com resultado `rejected` e motivo "Não é NF-e".
5. **Escopo do CNPJ.** Se `dest/CNPJ` ≠ `company_settings.company_cnpj`, o resultado é `rejected` com motivo "Destinatário diferente do CNPJ da empresa". Isso cumpre a regra *"somente XMLs emitidos para o CNPJ da empresa entram no painel"*. NF-e com protocolo diferente de `cStat` 100 ou 150 também é `rejected` (não autorizada).
6. **Duplicidade por chave.** Se `access_key` (atributo `infNFe/@Id` sem o prefixo `NFe`) já existe em `invoices`, o resultado é `duplicate`. Cumpre a regra *"a mesma nota só aparece uma vez"*.
7. **Fornecedor.** Faz upsert em `suppliers` por `emit/CNPJ`, com `xNome`, `xFant`, `IE`, `xMun` e `UF`.
8. **Cabeçalho da nota.** Insere em `invoices`:
   - `nNF`, `serie`, `mod`, `dhEmi`, `natOp`;
   - totais de `ICMSTot` (`vProd`, `vFrete`, `vDesc`, `vNF`);
   - `additional_info` = `infCpl` + `infAdFisco`.
   - Status iniciais: `supplier_status`, `taxes_status` e `arrival_status` = `'pending'` (Aguardando validação), para não gerar falsos alertas; `entry_status` = `'pending_entry'`.
9. **Itens.** Insere em `invoice_items` cada `det`: `cProd`, `xProd`, `NCM`, `CFOP`, `uCom`, `qCom`, `vUnCom`, `vProd`, `infAdProd` e `xPed`.
10. **Impostos.** Insere em `invoice_taxes`:
    - totais da nota (`invoice_item_id = null`): ICMS, ICMS_ST, IPI, PIS, COFINS e FCP;
    - por item: CST, base, alíquota e valor.
11. **Pedido de compra.**
    - Extrai todo o texto do XML (todos os nós), normaliza os espaços e aplica `company_settings.purchase_order_regex` com a flag `i`.
    - Se encontrar: remove os espaços do grupo 1 (formato `XX/XXXXXX`), grava `purchase_order_number` e `purchase_order_raw_match` (trecho com ±40 caracteres), define `purchase_order_status = 'ok'` e insere em `invoice_validations` (`validation_type = 'purchase_order'`, `source = 'xml_regex'`, `status = 'ok'`, `details = {match, regex}`).
    - Se não encontrar: mantém `'not_ok'` e insere a validação `not_ok` com `details = {regex}`.
12. **Armazenamento.** Faz upload para `nfe-xml/nfe/{yyyy}/{mm}/{access_key}.xml` e grava `xml_storage_path`.
13. **Log e contadores.** Insere em `xml_import_logs` e incrementa o contador do batch correspondente.

**Eventos:**
- Só entram eventos registrados pela SEFAZ (`cStat` 135, 136 ou 155); os demais são `rejected`.
- Os eventos são gravados em `invoice_events` (ON CONFLICT DO NOTHING), e o arquivo vai para `events/{access_key}_{tpEvento}_{seq}.xml`.
- Um `cancellation_event` define `invoices.is_cancelled = true`, o que tira a nota da `pending_invoices_view`.
- Se o evento chegar antes da nota, a nota é marcada como cancelada no passo 8, pela consulta em `invoice_events`.
- Os eventos são registrados no log com status `imported`, mas não aparecem como pendentes.

**Transação:** os passos 7 a 11 rodam numa única RPC interna, `ingest_invoice_payload`, para garantir atomicidade. O passo 12 (upload) acontece antes dela, e o passo 13 usa a RPC `log_xml_import`.

**Chave de acesso:** 44 posições. Desde julho/2026, as 12 posições da raiz e ordem do CNPJ podem ter letras.

**Testes:** `npx deno test --no-lock --node-modules-dir=none supabase/tests`.

---

### `agent-finish-batch`

**Propósito:** fechar o ciclo de varredura e consolidar os contadores.

**Autenticação:** agente.

**Input:**
```json
{ "batch_id": "uuid", "files_found": 37 }
```

**Output:**
```json
{ "batch_id": "uuid", "files_imported": 30, "files_duplicated": 5, "files_rejected": 1, "files_error": 1 }
```

**Regras:**
- O batch precisa pertencer ao agente autenticado; caso contrário, responde `403`.
- Recalcula os contadores a partir de `xml_import_logs` (fonte da verdade) e define `finished_at = now()`.

---

### `agent-get-pending-for-erp` (fase futura)

**Propósito:** listar as notas pendentes que o agente deve consultar no ERP via ODBC.

**Autenticação:** agente.

**Input:**
```json
{ "limit": 200, "only_stale_minutes": 30 }
```

**Output:**
```json
{ "items": [ { "access_key": "...", "invoice_number": "...", "series": "...", "supplier_cnpj": "...", "purchase_order_number": "...", "total_amount": 0, "taxes": [] } ] }
```

**Regras:**
- Seleciona `entry_status = 'pending_entry'` e `is_cancelled = false`.
- Inclui apenas notas com `last_erp_check_at` nulo ou mais antigo que `only_stale_minutes`.
- Ordena por `issue_date`.

---

### `agent-submit-erp-validation` (fase futura)

**Propósito:** receber os resultados das consultas ODBC e atualizar as colunas Fornecedor, Pedido, Impostos e Chegou, além do status de entrada.

**Autenticação:** agente.

**Input:**
```json
{ "results": [ { "access_key": "...", "supplier": {"status":"ok","erp_supplier_code":"F001"}, "purchase_order": {"status":"ok","details":{}}, "taxes": {"status":"not_ok","details":{"divergencias":[]}}, "arrival": {"status":"ok"}, "already_entered": false } ] }
```
- Até 500 resultados por chamada.

**Output:**
```json
{ "updated": 120, "not_found": ["access_key"] }
```

**Regras:**
- Cada status recebido deve pertencer ao enum `validation_status`.
- Atualiza os 4 status e `last_erp_check_at`.
- Em `suppliers`, grava `erp_supplier_code`.
- Se `already_entered = true`, define `entry_status = 'entered'` e `entered_at = now()`. A nota sai da lista principal.
- Insere uma linha por tipo de validação em `invoice_validations`, com `source = 'erp_odbc'` e `agent_id`.
- **Regra da fase futura:** na coluna Pedido, `ok` passa a significar "pedido encontrado no XML **e** existente no ERP".

---

### `admin-invite-user`

**Propósito:** convidar um colaborador de qualquer departamento para o painel.

**Autenticação:** usuário logado com `role = 'admin'`.

**Input:**
```json
{ "email": "joao@empresa.com.br", "full_name": "João", "department": "recebimento", "role": "receiving" }
```

**Output:**
```json
{ "user_id": "uuid", "invited": true }
```

**Regras:**
- Valida o formato do e-mail e o `role` contra o enum.
- Chama `auth.admin.inviteUserByEmail` com `redirectTo = /aceitar-convite`.
- Em seguida, atualiza `profiles` (já criado pelo trigger `handle_new_user`) com nome, departamento e papel.
- Se o e-mail já existir, responde `409`.
- Grava `audit_logs` com `action = 'user_invited'`.

---

### `admin-create-agent`

**Propósito:** cadastrar um agente local e gerar a chave de acesso dele.

**Autenticação:** admin.

**Input:**
```json
{ "name": "Agente Servidor Fiscal" }
```

**Output:**
```json
{ "agent_id": "uuid", "api_key": "nfa_..." }
```
- A chave é exibida **uma única vez**.

**Regras:**
- Gera 32 bytes aleatórios com `crypto.getRandomValues` e prefixo `nfa_`.
- Armazena apenas o hash SHA-256 em `api_key_hash`.
- Grava `audit_logs` com `action = 'agent_created'`.

---

### `admin-rotate-agent-key` [EXTENSÃO]

**Propósito:** gerar uma nova chave para um agente existente, em caso de vazamento ou troca de máquina.

**Autenticação:** admin.

**Input:**
```json
{ "agent_id": "uuid" }
```

**Output:**
```json
{ "api_key": "nfa_..." }
```

**Regras:**
- Substitui `api_key_hash`; a chave antiga deixa de funcionar imediatamente.
- Grava `audit_logs` com `action = 'agent_key_rotated'`.

---

### `reprocess-invoice-xml`

**Propósito:** reler o XML armazenado e reaplicar o parse e a regex do pedido, por exemplo depois de ajustar a regex em `/admin/configuracoes`.

**Autenticação:** admin.

**Input:**
```json
{ "invoice_ids": ["uuid"] }
```
ou, para reprocessar em lote:
```json
{ "filter": { "purchase_order_status": "not_ok" }, "after": null }
```
`filter` vazio (`{}`) pega todas as notas pendentes não canceladas. `after` recebe o `next` da resposta anterior.

**Output:**
```json
{ "processed": 42, "changed": 5, "errors": [{ "invoice_id": "uuid", "reason": "Arquivo XML não encontrado" }], "next": "uuid ou null" }
```

**Regras:**
- Processa no máximo 50 notas por chamada, para caber no limite de processamento da função. O painel chama em sequência até `next` vir nulo.
- `changed` conta as notas em que o pedido de compra (número ou situação) mudou.
- Baixa o arquivo de `xml_storage_path` e reaplica o passo 11 de `agent-ingest-xml`.
- Grava tudo em uma transação por nota, pela RPC `reprocess_invoice_payload` (só `service_role`). Do fornecedor, só completa campos vazios.
- Atualiza os itens e impostos (delete + insert) **somente** se `entry_status = 'pending_entry'`.
- Não altera os status vindos do ERP (`source = 'erp_odbc'`), exceto a coluna Pedido enquanto não houver validação do ERP ou manual.
- Insere uma nova linha em `invoice_validations` (`source = 'xml_regex'`, `details.reprocessed = true`).
- Grava `audit_logs` com `action = 'invoice_reprocessed'`.

---

### `download-invoice-xml` (substituída)

> Não foi criada. A tela gera a signed URL de 60 segundos direto no Storage, porque a política `nfe_xml_select_active_users` já restringe a leitura do bucket a usuários ativos. O contrato abaixo fica como referência.

**Propósito:** liberar o download do XML original no detalhe da nota.

**Autenticação:** usuário logado e ativo (`is_active_user()`).

**Input:**
```json
{ "invoice_id": "uuid" }
```

**Output:**
```json
{ "signed_url": "https://...", "expires_in": 60, "file_name": "{access_key}.xml" }
```

**Regras:**
- Gera uma signed URL de 60 segundos para o bucket privado `nfe-xml`.
- Se a nota não existir, responde `404`.

---

## Postgres Functions (RPC/triggers)

### Funções auxiliares de segurança

Todas as funções desta seção são **SECURITY DEFINER** e **STABLE**, com `search_path = public`. São usadas pelas políticas RLS e pelas RPCs.

| Função | Retorno | Regra |
|---|---|---|
| `current_user_role()` | `user_role` | `role` de `profiles` onde `id = auth.uid()` |
| `is_admin()` | boolean | `role = 'admin'` e `is_active = true` |
| `is_active_user()` | boolean | existe um profile com `is_active = true` |
| `can_enter_invoice()` | boolean | `role` em (`admin`, `entry_approver`) e ativo |

---

### `get_pending_invoices(p_search, p_supplier_id, p_date_from, p_date_to, p_purchase_order_status, p_supplier_status, p_taxes_status, p_arrival_status, p_limit, p_offset, p_imported_from)`

- **Tipo:** RPC chamável pelo client. SECURITY INVOKER (respeita a RLS).
- **Propósito:** fonte da lista `/notas-pendentes` e da página `/recebimento`.
- **Input:**
  - todos os filtros são opcionais (null = sem filtro);
  - `p_limit` tem padrão 50 e máximo 200;
  - `p_offset` tem padrão 0.
- **Output:** `setof` registros com:
  - `id`, `access_key`, `invoice_number`, `series`, `issue_date`, `total_amount`;
  - `supplier_id`, `supplier_name`, `supplier_cnpj`;
  - `purchase_order_number` e os 4 status;
  - `total_count` (via window function).
- **Regras:**
  - Consulta `pending_invoices_view` (`entry_status = 'pending_entry'` e não cancelada).
  - `p_search` usa ILIKE em número, pedido, razão social e nome fantasia. Chave de acesso e CNPJ entram na busca a partir de 8 caracteres, com ou sem pontuação, para um número curto não casar por acaso.
  - `p_imported_from` filtra pelo dia em que a nota entrou no painel (usado pelo card "Importadas hoje").
  - `p_date_from` e `p_date_to` são dias no horário de Brasília, ambos inclusive.
  - Ordena por `issue_date desc`.
  - Exige `is_active_user()`.
- **Dispara:** chamada HTTP via `supabase.rpc`.

---

### `get_dashboard_summary()`

- **Tipo:** RPC.
- **Propósito:** alimentar os cards da página `/resumo`.
- **Output:**
```json
{ "pending_count": 0, "without_po_count": 0, "pending_total_amount": 0, "imported_today": 0, "has_invoices": false }
```
- **Regras:**
  - Os totais saem de `pending_invoices_view`.
  - `without_po_count` conta as notas com `purchase_order_status = 'not_ok'`.
  - `imported_today` conta as notas com `created_at` no dia atual, fuso America/Sao_Paulo.
  - `has_invoices` diz se já houve alguma importação, para a mensagem de painel vazio.
  - Exige `is_active_user()`.
- **Dispara:** RPC.

---

### `get_invoice_detail(p_invoice_id uuid)`

- **Tipo:** RPC.
- **Segurança:** SECURITY DEFINER, só para trazer o nome de quem validou.
- **Propósito:** alimentar a página `/notas-pendentes/:id`.
- **Output:** jsonb com as chaves:
  - `invoice` (incluindo `purchase_order_raw_match`);
  - `supplier`;
  - `items[]`;
  - `taxes` (`totals[]`, `by_item[]`);
  - `validations[]` (ordenadas por `created_at desc`, com o nome de quem validou);
  - `events[]`.
- **Regras:** exige `is_active_user()`. Se a nota não existir, retorna null.
- **Dispara:** RPC.

---

### `get_import_stats(p_days int)`

- **Tipo:** RPC (somente admin).
- **Propósito:** alimentar o gráfico da página `/admin/importacoes`.
- **Input:** `p_days` com padrão 30, mínimo 1 e máximo 365. O período termina hoje, em dias de Brasília.
- **Output:** `setof (day date, status import_status, total int)`.
- **Regras:** se `is_admin()` for falso, gera `raise exception 'forbidden'`.
- **Dispara:** RPC.

---

### `get_suppliers_summary(p_search text)` [EXTENSÃO]

- **Tipo:** RPC.
- **Propósito:** alimentar a página `/fornecedores` com a contagem de notas pendentes por fornecedor, que a ESTRUTURA exige mas não detalhava.
- **Output:** `setof (supplier_id, cnpj, legal_name, trade_name, city, state, erp_supplier_code, pending_count, pending_amount)`, com no máximo 500 linhas e os fornecedores com mais notas primeiro.
- **Regras:** exige `is_active_user()`.
- **Dispara:** RPC.

---

### `update_company_settings(p_company_cnpj, p_company_name, p_watched_folder_path, p_purchase_order_regex, p_agent_poll_interval_seconds)`

- **Tipo:** RPC, SECURITY DEFINER.
- **Propósito:** salvar as alterações da página `/admin/configuracoes`.
- **Regras:**
  - Exige `is_admin()`.
  - O CNPJ deve ter 14 dígitos com DV válido.
  - A regex é validada com `regexp_match('', p_regex)` (exceção se for inválida) e deve conter um grupo de captura.
  - O intervalo deve estar entre 30 e 3600 segundos.
  - Grava `audit_logs` (`settings_updated`) com `payload` antes/depois.
- **Output:** a linha atualizada.
- **Dispara:** RPC.

---

### `set_user_role(p_user_id uuid, p_role user_role, p_is_active boolean)`

- **Tipo:** RPC, SECURITY DEFINER.
- **Propósito:** alterar o papel ou ativar/desativar um usuário na página `/admin/usuarios`.
- **Regras:**
  - Exige `is_admin()`.
  - O admin não pode remover o próprio papel de admin nem se desativar.
  - Não é permitido deixar o sistema sem nenhum admin ativo.
  - Grava `audit_logs` (`user_role_changed`).
- **Dispara:** RPC.

---

### `list_panel_users()`

- **Tipo:** RPC, SECURITY DEFINER.
- **Propósito:** listar os usuários na página `/admin/usuarios`.
- **Regras:** exige `is_admin()`. `invite_pending` é `true` para quem ainda não definiu a senha.
- **Dispara:** RPC.

---

### `enter_invoice(p_invoice_id uuid)` (fase futura)

- **Tipo:** RPC, SECURITY DEFINER.
- **Propósito:** efetivar a entrada de uma nota pelo painel.
- **Regras:**
  - Exige `can_enter_invoice()`.
  - A nota deve estar `pending_entry` e não cancelada.
  - Os 4 status (`supplier`, `purchase_order`, `taxes`, `arrival`) devem estar `'ok'`; caso contrário, gera a exceção `validations_not_ok`.
  - Define `entry_status = 'entered'`, `entered_at = now()` e `entered_by = auth.uid()`.
  - Grava `audit_logs` (`invoice_entered`).
- **Output:** `{ id, entry_status, entered_at }`.
- **Dispara:** RPC.

---

### `ingest_invoice_payload(p_payload jsonb, p_agent_id uuid)` [EXTENSÃO]

- **Tipo:** RPC interna. O `EXECUTE` é revogado de `anon`/`authenticated` e concedido só ao `service_role`.
- **Propósito:** gravar de forma atômica fornecedor, nota, itens, impostos e a validação de pedido a partir do JSON já parseado por `agent-ingest-xml`.
- **Regras:**
  - `ON CONFLICT (access_key) DO NOTHING`, retornando `duplicate` em caso de conflito.
  - Marca `is_cancelled` se já existir um evento 110111 para a chave.
- **Output:** `{ status, invoice_id }`.
- **Dispara:** chamada pela Edge Function.

---

### Triggers

| Trigger | Tabela / evento | Propósito |
|---|---|---|
| `set_updated_at` | BEFORE UPDATE em `company_settings`, `profiles`, `local_agents`, `suppliers`, `invoices` | define `updated_at = now()` |
| `handle_new_user` | AFTER INSERT em `auth.users` (SECURITY DEFINER) | cria `profiles` com `role = 'viewer'` e `is_active = false`, `email`, `full_name` e `department` vindos de `raw_user_meta_data` (ou do próprio e-mail). Quem ativa é `admin-invite-user` (defesa contra signup público ligado por engano) |
| `protect_profile_role` | BEFORE UPDATE em `profiles` | se `role` ou `is_active` mudarem e `is_admin()` for falso (e não for service role), gera `raise exception 'forbidden'`. Garante que o usuário só edita nome e departamento |
| `apply_cancellation_event` [EXTENSÃO] | AFTER INSERT em `invoice_events` | quando `event_type = '110111'`, define `invoices.is_cancelled = true` e vincula `invoice_id`. Tira a nota cancelada da lista de pendentes |

---

### Cron Jobs (pg_cron)

| Job | Frequência | Regra |
|---|---|---|
| `cron_mark_stale_agents` | `*/10 * * * *` (a cada 10 min) | para cada agente ativo com `last_heartbeat_at < now() - 15 min`, insere em `audit_logs` (`action = 'agent_offline_alert'`), um alerta por queda e no máximo 1 por hora por agente. Exibido em `/admin/agentes` e como aviso no menu do admin; sem notificação externa ("Só web interna") |
| `cron_purge_old_import_logs` | `0 6 1 * *` em UTC (mensal, dia 1 às 03:00 de Brasília) | apaga de `xml_import_logs` os registros com `status = 'duplicate'` e `created_at < now() - 90 days`, mantendo o último registro de cada arquivo (sem ele, o agente reenviaria o arquivo). Apaga também o histórico das rotinas com mais de 30 dias |
| `cron_close_orphan_batches` [EXTENSÃO] | `0 * * * *` (de hora em hora) | fecha os batches com `finished_at IS NULL` há mais de 2 h, recalculando os contadores, para manter o histórico de `/admin/importacoes` consistente |