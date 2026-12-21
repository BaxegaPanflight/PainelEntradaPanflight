# PRS — Painel de Entrada de Notas Fiscais (XML → ERP)

## Mapa de RFs inferidos (PRD)
- RF-01: Importar automaticamente XMLs da pasta compartilhada via agente local
- RF-02: Aceitar apenas NF-e emitidas para o CNPJ da empresa (demais rejeitadas e registradas)
- RF-03: Evitar duplicidade por chave de acesso/hash
- RF-04: Extrair dados da nota (cabeçalho, fornecedor, itens, impostos)
- RF-05: Localizar "Pedido de compra: XX/XXXXXX" por regex em todo o XML (OK/Não OK)
- RF-06: Listar notas pendentes de entrada com colunas Fornecedor, Pedido, Impostos, Chegou
- RF-07: Filtrar/buscar notas por fornecedor, número, data, pedido e status
- RF-08: Exibir detalhe da nota e baixar XML
- RF-09: Visão da equipe de recebimento (itens e coluna Chegou)
- RF-10: Login individual e gestão de usuários/papéis pelo Admin de TI
- RF-11: Configurar pasta monitorada, CNPJ e regex
- RF-12: Log de importações e monitoramento do agente
- RF-13: Registrar eventos (cancelamento, CC-e) sem listar como pendentes
- RF-14 (futuro): Validar com ERP via ODBC pelo agente local
- RF-15 (futuro): Efetivar entrada por usuário autorizado
- RF-16: Atualização em tempo real para vários usuários simultâneos

## 1. Requisitos de sistema

RS-01: O `nfe-local-agent` deve varrer `watched_folder_path` (obtido em `agent-heartbeat`) a cada `agent_poll_interval_seconds` (default 60s) e enviar a `agent-ingest-xml` apenas arquivos cujo SHA-256 não conste em `agent-get-known-hashes`.
Rastreia: RF-01, RF-03

RS-02: Toda chamada às Edge Functions `agent-*` sem header `x-agent-key` válido (hash SHA-256 presente em `local_agents` com `is_active = true`) deve retornar HTTP 401 sem gravar dados.
Rastreia: RF-01, RF-12

RS-03: `agent-ingest-xml` deve rejeitar com status `rejected` e motivo em `xml_import_logs` todo XML cujo `dest/CNPJ` difira de `company_settings.company_cnpj`, salvando o arquivo em `rejected/{file_hash}.xml`.
Rastreia: RF-02, RF-12

RS-04: Um XML com `access_key` já existente em `invoices` ou `file_hash` já processado deve gerar log `duplicate` e não criar nova linha (garantido também por `UNIQUE(access_key)`).
Rastreia: RF-03

RS-05: XMLs malformados ou que não sejam NF-e/evento devem gerar log `error`/`rejected` com motivo legível, sem interromper o lote.
Rastreia: RF-01, RF-12

RS-06: Para cada NF-e válida, a função deve gravar em transação: upsert de `suppliers` por CNPJ, `invoices`, todos os `invoice_items` (det) e `invoice_taxes` (ICMSTot e por item), e o arquivo em `nfe/{yyyy}/{mm}/{access_key}.xml`.
Rastreia: RF-04

RS-07: A função deve aplicar `purchase_order_regex` (case-insensitive, espaços normalizados) sobre todo o texto do XML; se casar, gravar `purchase_order_number` no formato `XX/XXXXXX`, `purchase_order_raw_match`, `purchase_order_status='ok'` e linha em `invoice_validations` com `source='xml_regex'`; caso contrário manter `not_ok`.
Rastreia: RF-05

RS-08: Notas recém-importadas devem ter `supplier_status`, `taxes_status` e `arrival_status` = `pending` (exibido "Aguardando validação") e `entry_status = 'pending_entry'`.
Rastreia: RF-06

RS-09: `get_pending_invoices` deve retornar apenas notas com `entry_status='pending_entry'` e `is_cancelled=false`, paginadas (`p_limit` ≤ 200), filtráveis por fornecedor, período, texto (número, chave, fornecedor, pedido) e cada status.
Rastreia: RF-06, RF-07

RS-10: A página `/notas-pendentes` deve renderizar badges verde (OK), vermelho (Não OK) e cinza (Aguardando) para as 4 colunas.
Rastreia: RF-06

RS-11: `get_invoice_detail` deve retornar em um único JSON cabeçalho, fornecedor, itens, impostos e histórico de validações; `download-invoice-xml` deve emitir signed URL com expiração de 60s apenas para usuários ativos.
Rastreia: RF-08

RS-12: `/recebimento` deve listar pendentes com itens expansíveis inline (descrição, quantidade, unidade) e coluna Chegou em destaque.
Rastreia: RF-09

RS-13: Cadastro público deve estar desabilitado; usuários só são criados via `admin-invite-user` (restrita a `is_admin()`), com trigger `handle_new_user` criando `profiles.role='viewer'`.
Rastreia: RF-10

RS-14: O trigger `protect_profile_role` deve bloquear alteração de `role`/`is_active` por não-admins; usuários com `is_active=false` não devem ler nenhuma tabela de notas.
Rastreia: RF-10

RS-15: `update_company_settings` deve ser executável apenas por admin, validar CNPJ com 14 dígitos e regex compilável, e registrar em `audit_logs`.
Rastreia: RF-11

RS-16: `reprocess-invoice-xml` deve reaplicar parse e regex a partir do Storage, inserindo nova linha em `invoice_validations` sem duplicar itens.
Rastreia: RF-05, RF-11

RS-17: `agent-start-batch`/`agent-finish-batch` devem manter contadores corretos em `xml_import_batches`; `/admin/importacoes` deve exibi-los com motivo por arquivo.
Rastreia: RF-12

RS-18: `cron_mark_stale_agents` (a cada 10 min) deve registrar alerta quando `last_heartbeat_at` > 15 min; `/admin/agentes` deve mostrar status online/offline.
Rastreia: RF-12

RS-19: Eventos `110111` e `110110` devem ser gravados em `invoice_events` (UNIQUE access_key, tipo, sequência); cancelamento deve setar `invoices.is_cancelled=true`, removendo-a da lista.
Rastreia: RF-13

RS-20 (futuro): `agent-submit-erp-validation` deve atualizar os 4 status, `last_erp_check_at` e `entry_status='entered'` quando a nota já existir no ERP, gravando `invoice_validations` com `source='erp_odbc'`.
Rastreia: RF-14

RS-21 (futuro): `enter_invoice` deve falhar se `can_enter_invoice()` for falso ou se qualquer status ≠ `ok`; em sucesso grava `entered_at`, `entered_by` e `audit_logs`.
Rastreia: RF-15

RS-22: Realtime em `invoices` e `xml_import_batches` deve fazer nova nota aparecer na lista em até 5s após a importação, sem recarregar a página.
Rastreia: RF-16

## 2. Arquitetura

```
[Rede interna]                                  [Nuvem]
Pasta compartilhada \\servidor\xml_nfe
        |
        v
+------------------+   HTTPS saída    +-----------------------------+
| nfe-local-agent  | ---------------> | Supabase Edge Functions     |
| (serviço Windows)|   x-agent-key    | agent-ingest-xml, batches,  |
|  + ODBC (futuro) |                  | heartbeat, erp-validation   |
+------------------+                  +-------------+---------------+
        |                                           | service role
   ERP (ODBC, futuro)                               v
                                      +-----------------------------+
                                      | Postgres (RLS) + Storage    |
                                      | nfe-xml + pg_cron + Realtime|
                                      +-------------+---------------+
                                                    | RPC / Realtime
                                                    v
                                      +-----------------------------+
                                      | Frontend Lovable (React)    |
                                      | Departamentos/Recebimento/TI|
                                      +-----------------------------+
```

- **Frontend**: SPA React gerada pelo Lovable, consome RPCs e Realtime com JWT do usuário.
- **Backend**: Supabase; toda escrita de notas passa por Edge Functions com service role.
- **Agente local**: única peça na rede interna, comunica só por HTTPS de saída — nenhuma porta da pasta ou do ERP exposta, atendendo à resposta "Será necessário um agente".

## 3. Stack tecnológica

- **Backend (não negociável)**: Supabase — Postgres (enums, view `security_invoker`, pg_trgm), Auth (email+senha, convite), Storage (bucket privado `nfe-xml`), Edge Functions Deno (parse XML, regex), Realtime, pg_cron. Plano Free suficiente na Fase 1; Pro R$125/mês ao passar de 500MB de XMLs.
- **Frontend**: Lovable + Supabase (Lovable Pro R$95/mês na construção). Embora você seja do TI, a Fase 1 é lista, filtros e detalhe — cenário onde o Lovable entrega mais rápido. Código manual fica só no `nfe-local-agent` (Python ou .NET), mantido por você, pois depende da rede interna.
- **IA**: nenhuma na Fase 1 (extração por regex, conforme resposta). Opção futura de fallback: Gemini 3.5 Flash (~US$0.30/Mtok in, US$2.50/Mtok out).
- **Automação**: agente + Edge Functions + pg_cron; sem Make.

## 4. Segurança

**Autenticação**: email+senha, cadastro público desligado, convites pelo Admin de TI. Agente autentica por `x-agent-key` (chave aleatória exibida uma vez; só o hash SHA-256 é salvo).

**RLS por tabela**:
| Tabela | Leitura | Escrita |
|---|---|---|
| company_settings | ativos | admin (RPC) |
| profiles | próprio ou admin | próprio (nome/depto); role só admin |
| local_agents | admin | admin |
| suppliers, invoices, invoice_items, invoice_taxes, invoice_events | `is_active_user()` | service role |
| invoice_validations | ativos | service role; manual via RPC (futuro) |
| xml_import_batches/logs, audit_logs | admin | service role/triggers |
| storage nfe-xml | ativos via signed URL | service role |

**LGPD / dados sensíveis**: XMLs contêm CNPJ/CPF, endereços e valores. Bucket privado, URLs de 60s, nenhum dado público; logs `duplicate` purgados após 90 dias; auditoria de ações administrativas e efetivação de entrada.

**Segredos**: `SUPABASE_SERVICE_ROLE_KEY` apenas em secrets das Edge Functions; chave do agente em variável de ambiente/cofre do Windows no servidor do agente; string ODBC só local, nunca enviada à nuvem. Nada hardcoded no frontend além da anon key.

## 5. Performance

**Carga esperada**: todos os departamentos com vários usuários simultâneos (dezenas), volume típico de centenas a poucos milhares de NF-e/mês; XML médio 10–50KB.

**Índices críticos**: `invoices(entry_status, issue_date desc)` para a lista principal; `invoices_status_combo_idx` para filtros de status; `access_key` unique e `xml_import_logs.file_hash` para deduplicação; `suppliers.legal_name` GIN trigram para busca; `invoice_items.invoice_id` para detalhe.

**Limites conhecidos**:
- Edge Function: timeout ~60s e payload recomendado < 6MB — o agente envia 1 XML por chamada (base64) e não em lote.
- Carga inicial da pasta (backlog): agente com concorrência limitada (ex.: 5 envios paralelos) e retry exponencial.
- Free tier: 500MB de banco/storage e 500K invocações/mês — com poll de 60s o heartbeat consome ~43K/mês, folga ampla.
- Paginação obrigatória (máx. 200 linhas) e Realtime filtrado para não sobrecarregar clientes simultâneos.
