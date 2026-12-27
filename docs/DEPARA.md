# DE-PARA — Painel de Entrada de Notas Fiscais (XML → ERP)

Matriz de rastreabilidade entre banco (Supabase), Edge Functions/RPCs e páginas do frontend Lovable. Os nomes são exatamente os da ESTRUTURA. O agente local `nfe-local-agent` aparece como chamador das functions `agent-*` e não como página. Itens marcados com (futuro) pertencem à fase de integração ODBC com o ERP.

## 1. Tabela (DB) → Functions/Endpoints → Páginas

| Tabela | Functions/Endpoints que a tocam | Páginas que a usam | Observação |
|---|---|---|---|
| company_settings | `agent-ingest-xml` (lê `company_cnpj`, `purchase_order_regex`), `agent-heartbeat` (lê `watched_folder_path`, `agent_poll_interval_seconds`), `reprocess-invoice-xml` (lê regex), `update_company_settings` (RPC) | `admin-settings` (`/admin/configuracoes`) | Tabela de 1 linha (seed). UPDATE somente com `is_admin()`. |
| profiles | trigger `handle_new_user`, trigger `protect_profile_role`, `admin-invite-user`, `set_user_role` (RPC), funções `current_user_role()`, `is_admin()`, `is_active_user()`, `can_enter_invoice()`, `enter_invoice` (futuro, grava `entered_by`) | `admin-users`, `my-account`, `accept-invite`, `login` (sessão) | `role`/`is_active` são alterados só por admin. O usuário edita apenas `full_name` e `department`. |
| local_agents | `admin-create-agent`, `agent-heartbeat`, todas as functions `agent-*` (validação do header `x-agent-key`), `cron_mark_stale_agents` | `admin-agents` (`/admin/agentes`) | Guarda apenas o `api_key_hash`. A chave em texto aparece uma única vez. |
| suppliers | `agent-ingest-xml` (upsert), `reprocess-invoice-xml`, `get_pending_invoices`, `get_invoice_detail`, `agent-submit-erp-validation` (futuro, `erp_supplier_code`) | `suppliers`, `pending-invoices` (filtro), `invoice-detail`, `receiving` | Escrita via service role. Índice trigram em `legal_name` para a busca. |
| xml_import_batches | `agent-start-batch`, `agent-finish-batch` | `admin-imports` (`/admin/importacoes`) | Realtime habilitado. SELECT somente com `is_admin()`. |
| xml_import_logs | `agent-ingest-xml`, `agent-get-known-hashes` (lê `file_hash`), `get_import_stats` (RPC), `cron_purge_old_import_logs` | `admin-imports` | Os registros `duplicate` com mais de 90 dias são purgados mensalmente. |
| invoices | `agent-ingest-xml`, `reprocess-invoice-xml`, `download-invoice-xml` (lê `xml_storage_path`), `get_pending_invoices` (via `pending_invoices_view`), `get_dashboard_summary`, `get_invoice_detail`, `agent-get-pending-for-erp` (futuro), `agent-submit-erp-validation` (futuro), `enter_invoice` (futuro) | `pending-invoices`, `invoice-detail`, `receiving`, `dashboard`, `suppliers` (contagem) | Realtime habilitado. Contém as 4 colunas de status: `supplier_status`, `purchase_order_status`, `taxes_status`, `arrival_status`. |
| invoice_items | `agent-ingest-xml`, `reprocess-invoice-xml`, `get_invoice_detail` | `invoice-detail` (aba Itens), `receiving` (itens inline) | UNIQUE (`invoice_id`, `item_number`). |
| invoice_taxes | `agent-ingest-xml`, `reprocess-invoice-xml`, `get_invoice_detail` | `invoice-detail` (aba Impostos) | `invoice_item_id` nulo indica o total da nota (ICMSTot). |
| invoice_validations | `agent-ingest-xml` (`source = 'xml_regex'`), `reprocess-invoice-xml`, `get_invoice_detail`, `agent-submit-erp-validation` (futuro, `erp_odbc`) | `invoice-detail` (aba Histórico) | Apenas INSERT. É o histórico por coluna de validação. |
| invoice_events | `agent-ingest-xml` (cancelamento/CC-e, marca `invoices.is_cancelled`) | `admin-imports` (indireto, via log) | Os eventos não são listados como pendentes. |
| audit_logs | `admin-invite-user`, `admin-create-agent`, `update_company_settings`, `set_user_role`, `cron_mark_stale_agents`, `enter_invoice` (futuro) | `admin-agents` (alerta de agente offline), `admin-users` | SELECT somente com `is_admin()`. |
| pending_invoices_view (view) | `get_pending_invoices` | `pending-invoices`, `receiving` | Usa `security_invoker = true` e filtra `entry_status = 'pending_entry' AND is_cancelled = false`. |
| storage `nfe-xml` (bucket) | `agent-ingest-xml` (upload), `reprocess-invoice-xml` (leitura), `download-invoice-xml` (signed URL de 60s) | `invoice-detail` (botão "Baixar XML") | Bucket privado. Caminhos: `nfe/`, `events/`, `rejected/`. |

## 2. Function/Endpoint → Tabelas → Páginas

| Function/Endpoint | Tabelas que toca | Página(s) que chama | Observação |
|---|---|---|---|
| `agent-ingest-xml` (Edge) | `local_agents`, `company_settings`, `suppliers`, `invoices`, `invoice_items`, `invoice_taxes`, `invoice_validations`, `invoice_events`, `xml_import_logs`, storage `nfe-xml` | — (chamada pelo `nfe-local-agent`) | Executa parse, aplica a regex do pedido e rejeita XMLs cujo CNPJ de destinatário difere do da empresa. |
| `agent-start-batch` (Edge) | `local_agents`, `xml_import_batches` | — (agente) | Abre o ciclo de varredura. |
| `agent-finish-batch` (Edge) | `local_agents`, `xml_import_batches` | — (agente) | Fecha o ciclo e grava os contadores. |
| `agent-heartbeat` (Edge) | `local_agents`, `company_settings` | — (agente) | Devolve a pasta e o intervalo configurados no painel. |
| `agent-wait-scan` (Edge) | `local_agents` | `pending-invoices` (botão **Atualizar agora**) | Registra o fim da leitura e entrega ao agente o pedido de leitura imediata. |
| `agent-get-known-hashes` (Edge) | `local_agents`, `xml_import_logs` | — (agente) | Evita o reenvio de arquivos já processados. |
| `agent-submit-erp-validation` (Edge, futuro) | `local_agents`, `invoices`, `invoice_validations`, `suppliers` | — (agente, ODBC) | Grava as validações com `source = 'erp_odbc'` e define `entry_status = 'entered'` quando a nota já tem entrada no ERP. |
| `agent-get-pending-for-erp` (Edge, futuro) | `local_agents`, `invoices` | — (agente) | Lista as chaves e pedidos que o agente deve consultar no ERP. |
| `admin-invite-user` (Edge) | `auth.users`, `profiles`, `audit_logs` | `admin-users` | Usa o e-mail nativo do Supabase Auth. O convidado conclui o cadastro em `accept-invite`. |
| `admin-create-agent` (Edge) | `local_agents`, `audit_logs` | `admin-agents` | Gera a chave do agente e grava apenas o hash. |
| `reprocess-invoice-xml` (Edge) | storage `nfe-xml`, `company_settings`, `invoices`, `invoice_items`, `invoice_taxes`, `invoice_validations`, `suppliers` | `invoice-detail` (somente admin) | Útil após alterar a regex do pedido. |
| `download-invoice-xml` (Edge) | `invoices`, storage `nfe-xml` | `invoice-detail` | Gera signed URL de 60s. |
| `get_pending_invoices` (RPC) | `pending_invoices_view` (`invoices` + `suppliers`) | `pending-invoices`, `receiving` | Lista paginada com filtros pelos 4 status. |
| `get_dashboard_summary` (RPC) | `invoices` | `dashboard` | Retorna pendentes, sem pedido, valor pendente e importadas hoje. |
| `get_invoice_detail` (RPC) | `invoices`, `suppliers`, `invoice_items`, `invoice_taxes`, `invoice_validations` | `invoice-detail`, `receiving` (itens inline) | Retorna JSON consolidado. |
| `get_import_stats` (RPC) | `xml_import_logs` | `admin-imports` | Agrupa por status e dia. |
| `update_company_settings` (RPC) | `company_settings`, `audit_logs` | `admin-settings` | Restrita a `is_admin()`. |
| `set_user_role` (RPC) | `profiles`, `audit_logs` | `admin-users` | Restrita a `is_admin()`. |
| `enter_invoice` (RPC, futuro) | `invoices`, `audit_logs`, `profiles` | `invoice-detail` (botão "Efetivar entrada") | Exige `can_enter_invoice()` e as 4 colunas de status em `'ok'`. |
| `handle_new_user` (trigger) | `auth.users` → `profiles` | `accept-invite` (indireto) | Cria o perfil com `role = 'viewer'`. |
| `protect_profile_role` (trigger) | `profiles` | `my-account` | Bloqueia a alteração de `role`/`is_active` por não-admin. |
| `set_updated_at` (trigger) | todas as tabelas com `updated_at` | — | Técnico, sem página associada. |
| `cron_mark_stale_agents` (pg_cron, 10 min) | `local_agents`, `audit_logs` | `admin-agents` (exibe o alerta) | Sem notificação externa, conforme a resposta "Só web interna". |
| `cron_purge_old_import_logs` (pg_cron, mensal) | `xml_import_logs` | — | Remove os registros `duplicate` com mais de 90 dias. |
| Supabase Auth (login/reset) | `auth.users`, `profiles` | `login`, `accept-invite`, `my-account` | Cadastro público desabilitado. |
| Realtime (`invoices`, `xml_import_batches`) | `invoices`, `xml_import_batches` | `pending-invoices`, `receiving`, `dashboard`, `admin-imports` | Atualiza as telas para vários usuários simultâneos sem recarregar. |

## Checagem de órfãos
- Todas as 12 tabelas, mais a view e o bucket, têm pelo menos uma function que escreve e uma que lê.
- `invoice_events` não tem página própria. Seus registros são visíveis pelo motivo gravado em `xml_import_logs`, na página `admin-imports`. Se for necessário exibi-los, o caminho é criar uma aba futura em `invoice-detail`.
- As páginas `login`, `accept-invite` e `my-account` usam apenas Auth e `profiles`.