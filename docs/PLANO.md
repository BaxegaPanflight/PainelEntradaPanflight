# Plano de Desenvolvimento — Painel de Entrada de Notas Fiscais (XML → ERP)

Caminho: **Lovable + Supabase** para o painel web; **agente local `nfe-local-agent`** (Python/.NET, mantido por você, do TI) para ler a pasta compartilhada. Ordem: fundação → funcionalidades → polimento. A integração ODBC com o ERP fica para fase futura, como você definiu.

## Fase 1 — Fundação
**Entregável:** banco criado, login por convite funcionando e layout base com menu.

- Tabelas: todas do `db/schemas.sql` (`company_settings`, `profiles`, `local_agents`, `suppliers`, `invoices`, `invoice_items`, `invoice_taxes`, `invoice_validations`, `invoice_events`, `xml_import_batches`, `xml_import_logs`, `audit_logs`), view `pending_invoices_view`, bucket `nfe-xml`, triggers `handle_new_user`, `protect_profile_role`, `set_updated_at`.
- Páginas: `/login`, `/aceitar-convite`, `/minha-conta`, layout com menu.
- Functions: `admin-invite-user`, RPC `set_user_role`.

- [ ] Criar projeto no Lovable conectado ao Supabase
- [ ] Rodar `db/schemas.sql` e conferir RLS, enums e bucket `nfe-xml`
- [ ] Seed de `company_settings` (CNPJ, pasta `\\servidor\xml_nfe`, regex do pedido)
- [ ] Login por email/senha sem cadastro público + aceitar convite
- [ ] Layout base com menu e controle de papel (admin vê área admin)

## Fase 2 — Construção
**Entregável:** XMLs da pasta compartilhada aparecem no painel com as colunas Fornecedor, Pedido, Impostos e Chegou.

- Functions: `admin-create-agent`, `agent-heartbeat`, `agent-start-batch`, `agent-finish-batch`, `agent-get-known-hashes`, `agent-ingest-xml`, `reprocess-invoice-xml`, `download-invoice-xml`.
- RPCs: `get_pending_invoices`, `get_invoice_detail`, `get_dashboard_summary`, `get_import_stats`, `update_company_settings`.
- Páginas: `/notas-pendentes`, `/notas-pendentes/:id`, `/recebimento`, `/resumo`, `/fornecedores`, `/admin/*`.

- [ ] Edge Functions do agente + ingestão com regex `Pedido de compra: XX/XXXXXX`
- [ ] Agente local `nfe-local-agent` lendo a pasta e enviando XMLs
- [ ] Lista clean de notas pendentes com badges e Realtime
- [ ] Detalhe da nota (itens, impostos, histórico, baixar XML, reprocessar)
- [ ] Recebimento, resumo e fornecedores
- [ ] Área admin: usuários, agentes, importações, configurações

## Fase 3 — Polimento e lançamento
**Entregável:** painel estável, com estados claros, automações de manutenção e publicado para todos os departamentos.

- Cron: `cron_mark_stale_agents`, `cron_purge_old_import_logs`.

- [ ] Estados vazio/erro/loading e mensagens em PT-BR
- [ ] Responsividade (tablet do recebimento)
- [ ] Cron jobs e alerta de agente offline no admin
- [ ] Teste com XMLs reais (duplicado, outro CNPJ, cancelamento, sem pedido)
- [ ] Publicar, instalar agente como serviço Windows e convidar usuários

**Fase futura (fora deste plano):** `agent-get-pending-for-erp`, `agent-submit-erp-validation` (ODBC) e `enter_invoice`.