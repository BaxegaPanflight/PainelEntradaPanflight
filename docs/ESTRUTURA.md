# Estrutura Técnica — Painel de Entrada de Notas Fiscais (XML → ERP)

## Caminho de construção

**Backend:** Supabase (PostgreSQL + Auth + Storage + Edge Functions + Realtime + Cron).

**Frontend:** Lovable + Supabase.

Por que Lovable:
- Você é do TI, mas o painel da Fase 1 é essencialmente lista, filtros e detalhe. É o cenário em que o Lovable entrega mais rápido (React + Tailwind + shadcn/ui com integração nativa ao Supabase).
- O componente que exige código de verdade é o **agente local** (`nfe-local-agent`): um script/serviço Windows que lê a pasta compartilhada e, futuramente, o ODBC do ERP. Ele fica fora do Lovable e é mantido por você, chamando as Edge Functions via HTTPS.

Assim você só mantém código onde é inevitável: na rede interna.

**Custos estimados:**
- Supabase Free (500MB, 50K auth) basta para a Fase 1. Se o volume de XMLs armazenados passar de 500MB, migre para o Pro (R$125/mês).
- Lovable Pro: R$95/mês durante a construção.
- Nenhuma API de IA é necessária, já que a extração do pedido é feita por regex, como você definiu.

---

## 1. Modelo de dados

Convenções:
- Todas as tabelas no schema `public`.
- Colunas `created_at timestamptz NOT NULL DEFAULT now()` e `updated_at timestamptz NOT NULL DEFAULT now()`, com trigger `set_updated_at`.
- Enums Postgres:
  - `validation_status`: `'pending'` (Aguardando validação), `'ok'`, `'not_ok'`
  - `user_role`: `'viewer'`, `'receiving'`, `'admin'`, `'entry_approver'`
  - `import_status`: `'imported'`, `'duplicate'`, `'rejected'`, `'error'`
  - `invoice_entry_status`: `'pending_entry'`, `'entered'`, `'ignored'`
  - `document_kind`: `'nfe'`, `'cancellation_event'`, `'correction_event'`, `'other'`

### company_settings
Configuração única da empresa: CNPJ do destinatário e pasta monitorada.
- `id` uuid PK default `gen_random_uuid()`
- `company_cnpj` varchar(14) NOT NULL
- `company_name` text NOT NULL
- `watched_folder_path` text NOT NULL (ex.: `\\servidor\xml_nfe`)
- `purchase_order_regex` text NOT NULL default `'pedido\s*de\s*compra\s*:?\s*(\d{2}\s*/\s*\d{6})'`
- `agent_poll_interval_seconds` int NOT NULL default 60
- `created_at`, `updated_at`
- Índices: nenhum adicional (tabela de 1 linha).

### profiles
Perfil de cada usuário autenticado e seu papel.
- `id` uuid PK FK → `auth.users(id)` ON DELETE CASCADE
- `full_name` text NOT NULL
- `email` text NOT NULL
- `department` text (compras, fiscal, financeiro, recebimento etc.)
- `role` user_role NOT NULL default `'viewer'`
- `is_active` boolean NOT NULL default true
- `created_at`, `updated_at`
- Índices: `profiles_role_idx (role)`, `profiles_email_idx unique (email)`

### local_agents
Registro dos agentes locais autorizados a enviar XMLs e, no futuro, resultados do ERP.
- `id` uuid PK
- `name` text NOT NULL
- `api_key_hash` text NOT NULL (hash SHA-256 da chave do agente)
- `hostname` text
- `is_active` boolean NOT NULL default true
- `last_heartbeat_at` timestamptz
- `agent_version` text
- `scan_requested_at`, `scan_taken_at`, `scan_finished_at`, `last_scan_at` timestamptz (botão **Atualizar agora** e horário da última leitura)
- `created_at`, `updated_at`
- Índices: `local_agents_api_key_hash_idx unique (api_key_hash)`

### suppliers
Fornecedores (emitentes) identificados nos XMLs.
- `id` uuid PK
- `cnpj` varchar(14) NOT NULL UNIQUE
- `legal_name` text NOT NULL
- `trade_name` text
- `state_registration` text
- `city` text
- `state` char(2)
- `erp_supplier_code` text (fase futura)
- `created_at`, `updated_at`
- Índices: `suppliers_cnpj_idx unique (cnpj)`, `suppliers_legal_name_trgm_idx gin (legal_name gin_trgm_ops)`

### xml_import_batches
Um ciclo de varredura da pasta compartilhada feito pelo agente.
- `id` uuid PK
- `agent_id` uuid FK → `local_agents(id)` NOT NULL
- `started_at` timestamptz NOT NULL default now()
- `finished_at` timestamptz
- `files_found` int NOT NULL default 0
- `files_imported` int NOT NULL default 0
- `files_duplicated` int NOT NULL default 0
- `files_rejected` int NOT NULL default 0
- `files_error` int NOT NULL default 0
- Índices: `xml_import_batches_agent_id_idx (agent_id)`, `xml_import_batches_started_at_idx (started_at desc)`

### xml_import_logs
Registro por arquivo lido: sucesso, duplicado, rejeitado ou erro, com motivo.
- `id` uuid PK
- `batch_id` uuid FK → `xml_import_batches(id)` ON DELETE CASCADE
- `file_name` text NOT NULL
- `file_hash` varchar(64) NOT NULL (SHA-256)
- `access_key` varchar(44)
- `document_kind` document_kind
- `status` import_status NOT NULL
- `reason` text (ex.: "Destinatário diferente do CNPJ da empresa", "XML inválido")
- `invoice_id` uuid FK → `invoices(id)` ON DELETE SET NULL
- `storage_path` text
- `created_at`
- Índices: `xml_import_logs_batch_id_idx (batch_id)`, `xml_import_logs_invoice_id_idx (invoice_id)`, `xml_import_logs_status_idx (status)`, `xml_import_logs_file_hash_idx (file_hash)`, `xml_import_logs_created_at_idx (created_at desc)`

### invoices
Cabeçalho de cada NF-e emitida para o CNPJ da empresa (uma por chave de acesso).
- `id` uuid PK
- `access_key` varchar(44) NOT NULL UNIQUE
- `invoice_number` text NOT NULL
- `series` text NOT NULL
- `model` varchar(2) default `'55'`
- `issue_date` timestamptz NOT NULL
- `supplier_id` uuid FK → `suppliers(id)` NOT NULL
- `recipient_cnpj` varchar(14) NOT NULL
- `operation_nature` text
- `total_products` numeric(15,2)
- `total_freight` numeric(15,2) default 0
- `total_discount` numeric(15,2) default 0
- `total_amount` numeric(15,2) NOT NULL
- `additional_info` text (infCpl/infAdFisco concatenados)
- `purchase_order_number` varchar(9) (formato `XX/XXXXXX`)
- `purchase_order_raw_match` text
- `supplier_status` validation_status NOT NULL default `'pending'`
- `purchase_order_status` validation_status NOT NULL default `'not_ok'`
- `taxes_status` validation_status NOT NULL default `'pending'`
- `arrival_status` validation_status NOT NULL default `'pending'`
- `entry_status` invoice_entry_status NOT NULL default `'pending_entry'`
- `is_cancelled` boolean NOT NULL default false
- `entered_at` timestamptz
- `entered_by` uuid FK → `profiles(id)`
- `xml_storage_path` text NOT NULL (bucket `nfe-xml`)
- `last_erp_check_at` timestamptz (fase futura)
- `created_at`, `updated_at`
- Índices: `invoices_access_key_idx unique`, `invoices_supplier_id_idx`, `invoices_entered_by_idx`, `invoices_entry_status_issue_date_idx (entry_status, issue_date desc)`, `invoices_invoice_number_idx`, `invoices_purchase_order_number_idx`, `invoices_status_combo_idx (supplier_status, purchase_order_status, taxes_status, arrival_status)`

### invoice_items
Itens (det) da NF-e.
- `id` uuid PK
- `invoice_id` uuid FK → `invoices(id)` ON DELETE CASCADE NOT NULL
- `item_number` int NOT NULL
- `product_code` text
- `description` text NOT NULL
- `ncm` varchar(8)
- `cfop` varchar(4)
- `unit` text
- `quantity` numeric(15,4) NOT NULL
- `unit_price` numeric(15,6) NOT NULL
- `total_price` numeric(15,2) NOT NULL
- `item_additional_info` text
- `item_purchase_order_ref` text (xPed, quando houver)
- UNIQUE (`invoice_id`, `item_number`)
- Índices: `invoice_items_invoice_id_idx (invoice_id)`

### invoice_taxes
Totais de impostos da nota (ICMSTot) e por item.
- `id` uuid PK
- `invoice_id` uuid FK → `invoices(id)` ON DELETE CASCADE NOT NULL
- `invoice_item_id` uuid FK → `invoice_items(id)` ON DELETE CASCADE (null = total da nota)
- `tax_type` text NOT NULL (`ICMS`, `ICMS_ST`, `IPI`, `PIS`, `COFINS`, `FCP`)
- `tax_base` numeric(15,2) default 0
- `tax_rate` numeric(7,4)
- `tax_amount` numeric(15,2) NOT NULL default 0
- `cst` varchar(3)
- Índices: `invoice_taxes_invoice_id_idx`, `invoice_taxes_invoice_item_id_idx`

### invoice_validations
Histórico de cada validação (regex na Fase 1, ERP na fase futura) por coluna.
- `id` uuid PK
- `invoice_id` uuid FK → `invoices(id)` ON DELETE CASCADE NOT NULL
- `validation_type` text NOT NULL check in (`'supplier'`, `'purchase_order'`, `'taxes'`, `'arrival'`)
- `status` validation_status NOT NULL
- `source` text NOT NULL check in (`'xml_regex'`, `'erp_odbc'`, `'manual'`)
- `details` jsonb
- `validated_by` uuid FK → `profiles(id)`
- `agent_id` uuid FK → `local_agents(id)`
- `created_at`
- Índices: `invoice_validations_invoice_id_idx`, `invoice_validations_validated_by_idx`, `invoice_validations_agent_id_idx`, `invoice_validations_type_created_idx (invoice_id, validation_type, created_at desc)`

### invoice_events
Eventos da NF-e (cancelamento, carta de correção) registrados mas não listados como pendentes.
- `id` uuid PK
- `access_key` varchar(44) NOT NULL
- `invoice_id` uuid FK → `invoices(id)` ON DELETE SET NULL
- `event_type` text NOT NULL (`110111` cancelamento, `110110` CC-e)
- `event_sequence` int default 1
- `event_date` timestamptz
- `description` text
- `xml_storage_path` text
- `created_at`
- UNIQUE (`access_key`, `event_type`, `event_sequence`)
- Índices: `invoice_events_access_key_idx`, `invoice_events_invoice_id_idx`

### audit_logs
Trilha de ações administrativas e, futuramente, de efetivação de entrada.
- `id` bigserial PK
- `actor_id` uuid FK → `profiles(id)`
- `action` text NOT NULL (`user_role_changed`, `settings_updated`, `invoice_entered`, `agent_created`)
- `entity` text NOT NULL
- `entity_id` uuid
- `payload` jsonb
- `created_at`
- Índices: `audit_logs_actor_id_idx`, `audit_logs_entity_idx (entity, entity_id)`, `audit_logs_created_at_idx (created_at desc)`

### View `pending_invoices_view`
View com `security_invoker = true` sobre `invoices` + `suppliers`. Filtra `entry_status = 'pending_entry' AND is_cancelled = false`. É a fonte da lista principal do painel.

### Storage
- Bucket privado `nfe-xml`, com caminhos:
  - `nfe/{yyyy}/{mm}/{access_key}.xml`
  - `events/{access_key}_{event_type}_{seq}.xml`
  - `rejected/{file_hash}.xml`

---

## 2. RLS e autenticação

**Autenticação:**
- Supabase Auth com email + senha.
- Cadastro público desabilitado: o Administrador de TI convida os usuários pela Edge Function `admin-invite-user`, que envia o convite pelo e-mail nativo do Supabase Auth. Isso atende à suposição de login individual e ao requisito de que o admin libera os acessos.
- Trigger `handle_new_user` em `auth.users` cria a linha em `profiles` com `role = 'viewer'`.
- O agente local **não usa Auth de usuário**: ele se autentica nas Edge Functions com o header `x-agent-key`, validado contra `local_agents.api_key_hash`. As functions gravam no banco com service role.

**Funções auxiliares (SECURITY DEFINER, STABLE):**
- `current_user_role()` → `user_role`
- `is_admin()` → boolean
- `is_active_user()` → boolean
- `can_enter_invoice()` → boolean (role em `'admin'`, `'entry_approver'`)

**Políticas por tabela:**

| Tabela | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| company_settings | usuários ativos | ninguém (seed) | `is_admin()` | ninguém |
| profiles | próprio registro, ou `is_admin()` | trigger apenas | próprio (`full_name`, `department`); `role`/`is_active` só `is_admin()` (via trigger de proteção) | ninguém (desativar via `is_active`) |
| local_agents | `is_admin()` | `is_admin()` via `admin-create-agent` | `is_admin()` | `is_admin()` |
| suppliers | usuários ativos | service role (Edge Function) | service role | ninguém |
| invoices | usuários ativos (`is_active_user()`) | service role | service role; colunas de entrada via RPC `enter_invoice` (fase futura) | ninguém |
| invoice_items | usuários ativos | service role | service role | ninguém |
| invoice_taxes | usuários ativos | service role | service role | ninguém |
| invoice_validations | usuários ativos | service role; `source = 'manual'` via RPC (fase futura) | ninguém | ninguém |
| invoice_events | usuários ativos | service role | ninguém | ninguém |
| xml_import_batches | `is_admin()` | service role | service role | ninguém |
| xml_import_logs | `is_admin()` | service role | ninguém | ninguém |
| audit_logs | `is_admin()` | via functions/triggers | ninguém | ninguém |
| storage `nfe-xml` | usuários ativos (download do XML) | service role | ninguém | ninguém |

Realtime habilitado em `invoices` e `xml_import_batches`. Com vários usuários simultâneos, cada um vê novas notas aparecerem sem recarregar a página.

---

## 3. Functions/endpoints

### Edge Functions (Deno)

- **`agent-ingest-xml`**
  - O que faz: recebe do agente local um XML (base64, nome do arquivo e hash) com o header `x-agent-key` e executa o fluxo:
    1. Valida o agente.
    2. Detecta duplicidade por `file_hash` e `access_key`.
    3. Faz o parse do XML e identifica `document_kind`.
    4. Rejeita se `dest/CNPJ` ≠ `company_settings.company_cnpj`.
    5. Faz upsert em `suppliers`.
    6. Insere `invoices`, `invoice_items` e `invoice_taxes`.
    7. Aplica a regex `purchase_order_regex` em todo o texto do XML (case-insensitive, espaços normalizados). Se encontrar, grava `purchase_order_number`, `purchase_order_status = 'ok'` e uma linha em `invoice_validations`; se não, mantém `'not_ok'`.
    8. Salva o arquivo no bucket `nfe-xml`.
    9. Grava em `xml_import_logs`.
  - Eventos (cancelamento, CC-e) vão para `invoice_events`; cancelamento marca `invoices.is_cancelled = true`.
  - Quando é chamada: pelo agente local, para cada arquivo novo detectado na pasta compartilhada.

- **`agent-start-batch`** / **`agent-finish-batch`**
  - O que faz: abre e fecha um registro em `xml_import_batches` e atualiza os contadores.
  - Quando é chamada: pelo agente, no início e no fim de cada varredura da pasta.

- **`agent-heartbeat`**
  - O que faz: atualiza `local_agents.last_heartbeat_at` e `agent_version`, e devolve `watched_folder_path` e `agent_poll_interval_seconds` de `company_settings`. Assim a pasta é configurável pelo painel.
  - Quando é chamada: pelo agente, a cada ciclo.

- **`agent-wait-scan`**
  - O que faz: registra o fim da leitura e espera até 60 segundos por um pedido de **Atualizar agora**.
  - Quando é chamada: pelo agente, entre uma leitura e outra.

- **`agent-get-known-hashes`**
  - O que faz: devolve os `file_hash` já processados, para o agente não reenviar arquivos.
  - Quando é chamada: pelo agente, no início do batch.

- **`agent-submit-erp-validation`** (fase futura)
  - O que faz: recebe do agente o resultado das consultas ODBC por `access_key` e atualiza:
    - `supplier_status`, `purchase_order_status`, `taxes_status`, `arrival_status`;
    - `entry_status = 'entered'` quando a nota já tem entrada no ERP;
    - `last_erp_check_at`.
  - Também insere em `invoice_validations` com `source = 'erp_odbc'`.
  - Quando é chamada: pelo agente, periodicamente.

- **`agent-get-pending-for-erp`** (fase futura)
  - O que faz: lista as chaves/pedidos pendentes para o agente consultar no ERP.
  - Quando é chamada: pelo agente.

- **`admin-invite-user`**
  - O que faz: convida um usuário por e-mail (`auth.admin.inviteUserByEmail`), define `role` e `department` e grava em `audit_logs`.
  - Quando é chamada: ação do admin na página `admin-users`.

- **`admin-create-agent`**
  - O que faz: gera uma chave aleatória, grava o hash em `local_agents` e devolve a chave em texto uma única vez.
  - Quando é chamada: ação do admin na página `admin-agents`.

- **`reprocess-invoice-xml`**
  - O que faz: relê o XML do Storage e reaplica o parse e a regex do pedido. Útil se a regex em `company_settings` for ajustada.
  - Quando é chamada: ação do admin no detalhe da nota ou em lote.

- **`download-invoice-xml`**
  - O que faz: gera uma signed URL (60s) do XML no bucket `nfe-xml`.
  - Quando é chamada: botão "Baixar XML" no detalhe da nota.

### Postgres RPCs

- **`get_pending_invoices(p_search text, p_supplier_id uuid, p_date_from date, p_date_to date, p_purchase_order_status validation_status, p_supplier_status validation_status, p_taxes_status validation_status, p_arrival_status validation_status, p_limit int, p_offset int)`**
  - Lista paginada e filtrada a partir de `pending_invoices_view`.
  - Busca por número da nota, chave, fornecedor ou pedido.

- **`get_dashboard_summary()`**
  - Totais de pendentes, quantidade sem pedido (`not_ok`), valor total pendente e notas importadas hoje.

- **`get_invoice_detail(p_invoice_id uuid)`**
  - Retorna o cabeçalho, o fornecedor, os itens, os impostos e o histórico de validações em JSON.

- **`get_import_stats(p_days int)`**
  - Estatísticas de `xml_import_logs` agrupadas por status e dia, para o admin.

- **`update_company_settings(...)`**
  - Restrita a `is_admin()`. Grava em `audit_logs`.

- **`set_user_role(p_user_id uuid, p_role user_role, p_is_active boolean)`**
  - Restrita a `is_admin()`.

- **`enter_invoice(p_invoice_id uuid)`** (fase futura)
  - Exige `can_enter_invoice()` e que as 4 colunas de status estejam `'ok'`.
  - Marca `entry_status = 'entered'`, `entered_at` e `entered_by`, e grava em `audit_logs`.

### Triggers e Cron

- **Triggers:**
  - `set_updated_at` em todas as tabelas com `updated_at`.
  - `handle_new_user` em `auth.users`.
  - `protect_profile_role` para impedir que um não-admin altere `role`/`is_active`.
- **Cron (pg_cron):**
  - `cron_mark_stale_agents`: a cada 10 min, registra alerta em `audit_logs` se um agente estiver sem heartbeat há mais de 15 min. O painel admin exibe esse alerta; não há notificação externa, conforme a resposta "Só web interna".
  - `cron_purge_old_import_logs`: mensal, remove de `xml_import_logs` os registros `duplicate` com mais de 90 dias.

### Agente local `nfe-local-agent` (fora do Supabase)

- Código e guia de instalação em `agente/` (C#, .NET Framework 4.8).
- Serviço Windows (mantido por você) que roda na rede interna:
  1. Lê a pasta compartilhada.
  2. Calcula o SHA-256 de cada arquivo.
  3. Envia os XMLs novos para `agent-ingest-xml`.
- Na fase futura, também abre a conexão ODBC com o ERP e envia os resultados para `agent-submit-erp-validation`.
- É necessário porque, como você respondeu, o ERP e a pasta só são acessíveis pela rede interna.

---

## 4. Páginas do frontend

- **`/login`**: autenticação por email e senha, com link "esqueci a senha". Sem cadastro público.

- **`/aceitar-convite`** (`accept-invite`): o usuário convidado define a senha e o nome a partir do link enviado por `admin-invite-user`.

- **`/notas-pendentes`** (`pending-invoices`, página inicial): lista clean das notas pendentes de entrada.
  - Colunas: número/série, fornecedor, data de emissão, valor total, pedido de compra, e os badges **Fornecedor**, **Pedido**, **Impostos** e **Chegou** (verde OK / vermelho Não OK / cinza Aguardando validação).
  - Filtros: fornecedor, período, número, pedido e status. Usa a RPC `get_pending_invoices`.
  - Atualização em tempo real via Realtime.

- **`/notas-pendentes/:id`** (`invoice-detail`): detalhe completo da nota.
  - Exibe o cabeçalho, o fornecedor, a chave de acesso e o pedido de compra extraído com o trecho encontrado (`purchase_order_raw_match`).
  - Abas: itens, impostos e histórico de validações.
  - Botões: "Baixar XML" e, para o admin, "Reprocessar".
  - Na fase futura, botão "Efetivar entrada" (`enter_invoice`), visível só para `entry_approver`/`admin`.

- **`/recebimento`** (`receiving`): visão filtrada para a equipe de recebimento.
  - Mostra notas pendentes com foco em fornecedor, itens e quantidades, e a coluna **Chegou** em destaque.
  - Permite expandir os itens inline para conferir com a mercadoria.

- **`/resumo`** (`dashboard`): cards de `get_dashboard_summary`: pendentes, sem pedido de compra, valor pendente e importadas hoje.

- **`/fornecedores`** (`suppliers`): lista de fornecedores identificados nos XMLs, com quantidade de notas pendentes de cada um e link para a lista filtrada.

- **`/admin/importacoes`** (`admin-imports`): histórico de `xml_import_batches` e `xml_import_logs`.
  - Lista arquivos importados, duplicados, rejeitados (ex.: outro CNPJ, evento) e com erro, com o motivo de cada um.
  - Gráfico de `get_import_stats`.

- **`/admin/usuarios`** (`admin-users`): convidar usuários, definir departamento e papel (`viewer`, `receiving`, `admin`, `entry_approver`) e ativar ou desativar contas.

- **`/admin/agentes`** (`admin-agents`): cadastrar agentes locais, gerar a chave e ver o último heartbeat, a versão e o status (online/offline).

- **`/admin/configuracoes`** (`admin-settings`): editar o CNPJ da empresa, o caminho da pasta compartilhada monitorada, a regex do pedido de compra e o intervalo de varredura.

- **`/minha-conta`** (`my-account`): o usuário edita o nome e o departamento e troca a senha.

---

## 5. Integrações externas

- **Pasta compartilhada da rede interna (via `nfe-local-agent`)**
  - Fonte dos XMLs. Você respondeu "Pasta compartilhada", e ela não é acessível pela nuvem.
  - Por isso o agente local lê a pasta e envia os arquivos pelas Edge Functions `agent-start-batch`, `agent-get-known-hashes`, `agent-ingest-xml` e `agent-finish-batch`.
  - Sem custo de terceiros.

- **ERP via ODBC (fase futura, via `nfe-local-agent`)**
  - Valida fornecedor, pedido de compra, impostos e chegada, e identifica as notas já com entrada.
  - Como você já tem acesso ODBC na sua máquina e indicou que "será necessário um agente", a conexão ODBC fica 100% no agente local. O agente só envia os resultados à Edge Function `agent-submit-erp-validation` por HTTPS de saída, sem abrir portas do ERP para a internet.

- **Supabase Auth (e-mail nativo)**
  - Convites e redefinição de senha dos usuários dos departamentos.
  - Não é necessário Resend, pois não há notificações operacionais por e-mail ("Só web interna").

- **APIs de IA: não utilizadas na Fase 1**
  - A extração de "Pedido de compra: XX/XXXXXX" é feita por regex/parsing, conforme sua resposta.
  - Se no futuro surgirem variações de texto livre, a opção custo-eficiente seria o Gemini 3.5 Flash (~US$0.30/Mtok in, US$2.50/Mtok out), chamado apenas dentro de `agent-ingest-xml` quando a regex falhar.

- **Automação**
  - Não há Make nem outra ferramenta de automação.
  - Todo o fluxo recorrente roda no agente local + Edge Functions + pg_cron.
