# Páginas do Frontend — Painel de Entrada de Notas Fiscais (XML → ERP)

Frontend construído no **Lovable** (React + Tailwind + shadcn/ui) sobre **Supabase**. Todas as rotas abaixo seguem exatamente a ESTRUTURA. Papéis (enum `user_role`): `viewer` (usuário dos departamentos), `receiving` (equipe de recebimento), `admin` (Administrador de TI), `entry_approver` (autorizado a efetivar entrada, fase futura). Usuários com `is_active = false` são deslogados e veem a mensagem "Conta desativada, procure o TI".

Legenda de badges usada em todo o painel: **verde = OK**, **vermelho = Não OK**, **cinza = Aguardando validação**.

---

### Login (`/login`)
- **Rota:** `/login`
- **Propósito:** autenticar por e-mail e senha os colaboradores convidados pelo TI, sem cadastro público.
- **Seções da tela:**
  - Cabeçalho com logo e nome "Painel de Entrada de Notas Fiscais".
  - Formulário com e-mail, senha e botão "Entrar".
  - Link "Esqueci a senha", que abre um campo de e-mail e dispara a recuperação do Supabase Auth.
  - Texto de apoio: "Acesso liberado pelo TI. Não tem conta? Solicite ao administrador."
- **Estados:**
  - Vazio: formulário em branco.
  - Carregando: botão desabilitado com spinner "Entrando...".
  - Erro: alerta inline "E-mail ou senha inválidos"; para conta inativa, "Conta desativada, procure o TI"; em falha de rede, "Não foi possível conectar. Tente novamente".
- **Permissões:** pública. Usuário já logado é redirecionado para `/notas-pendentes`.

### Aceitar convite (`/aceitar-convite`)
- **Rota:** `/aceitar-convite` (`accept-invite`)
- **Propósito:** permitir que o colaborador convidado pela Edge Function `admin-invite-user` defina nome e senha.
- **Seções da tela:**
  - Mensagem de boas-vindas com o e-mail do convite (somente leitura).
  - Formulário: nome completo, departamento (pré-preenchido pelo admin, editável), senha e confirmação de senha.
  - Indicador de força da senha.
  - Botão "Ativar acesso".
- **Estados:**
  - Vazio: campos de nome e senha em branco.
  - Carregando: validação do token do link com skeleton; ao salvar, botão com spinner.
  - Erro: convite expirado ou inválido mostra "Link expirado, peça um novo convite ao TI"; senhas diferentes geram erro de campo.
- **Permissões:** acessível apenas via link de convite com token válido. Após concluir, redireciona para `/notas-pendentes`.

### Notas pendentes (`/notas-pendentes`)
- **Rota:** `/notas-pendentes` (`pending-invoices`, página inicial)
- **Propósito:** exibir de forma clean todas as notas emitidas para o CNPJ da empresa que ainda não tiveram entrada no ERP, com as colunas de validação Fornecedor, Pedido, Impostos e Chegou.
- **Seções da tela:**
  - Barra superior: título, contador "X notas pendentes" e indicador de atualização em tempo real (Realtime em `invoices`), horário da última leitura da pasta ("Última atualização") e botão **Atualizar agora**, que pede ao agente a leitura imediata (RPCs `request_scan` e `get_scan_status`).
  - Busca única: número da nota, chave de acesso, fornecedor ou pedido de compra.
  - Barra de filtros: fornecedor (combobox), período de emissão, e status de Fornecedor, Pedido, Impostos e Chegou (OK / Não OK / Aguardando). Botão "Limpar filtros". Filtros refletidos na URL, para permitir o link vindo de `/fornecedores`.
  - Tabela paginada (RPC `get_pending_invoices`), com as colunas:
    - Número/série
    - Fornecedor (razão social + CNPJ formatado)
    - Data de emissão
    - Valor total (R$)
    - Pedido de compra (`XX/XXXXXX` ou "—")
    - Badges Fornecedor, Pedido, Impostos e Chegou
  - Clique na linha abre `/notas-pendentes/:id`.
  - Toast discreto "Nova nota importada" quando o Realtime insere uma linha.
  - Paginação no rodapé.
- **Estados:**
  - Vazio sem dados: "Nenhuma nota pendente. Assim que novos XMLs chegarem na pasta compartilhada, eles aparecerão aqui."
  - Vazio com filtros: "Nenhuma nota encontrada para esses filtros" + botão limpar.
  - Carregando: skeleton de 10 linhas na tabela.
  - Erro: banner "Não foi possível carregar as notas" com botão "Tentar novamente". Se o Realtime cair, aviso "Atualização automática pausada".
- **Permissões:**
  - Todos os papéis ativos (`viewer`, `receiving`, `admin`, `entry_approver`) acessam.
  - `admin` vê também uma ação em lote "Reprocessar selecionadas", que chama `reprocess-invoice-xml`.
  - Na fase futura, `entry_approver` e `admin` verão um indicador "Pronta para entrada" nas notas com os 4 status OK.

### Detalhe da nota (`/notas-pendentes/:id`)
- **Rota:** `/notas-pendentes/:id` (`invoice-detail`)
- **Propósito:** mostrar todos os dados de uma NF-e, o pedido de compra extraído e o histórico de validações.
- **Seções da tela:**
  - Breadcrumb de volta para a lista, preservando os filtros.
  - Card de cabeçalho:
    - Número/série, modelo, data de emissão e natureza da operação.
    - Valor total, produtos, frete e desconto.
    - Chave de acesso com botão copiar.
  - Card do fornecedor: razão social, fantasia, CNPJ, IE e cidade/UF.
  - Card do pedido de compra:
    - Número extraído com o badge.
    - Trecho encontrado (`purchase_order_raw_match`) destacado.
    - Se não encontrado: "Padrão 'Pedido de compra: XX/XXXXXX' não localizado no XML".
  - Painel com os 4 badges de validação e a data da última checagem do ERP (fase futura).
  - Abas (dados da RPC `get_invoice_detail`):
    - **Itens:** nº, código, descrição, NCM, CFOP, unidade, quantidade, valor unitário, total e xPed.
    - **Impostos:** totais por tipo (ICMS, ICMS ST, IPI, PIS, COFINS, FCP) e detalhe por item.
    - **Histórico de validações:** tipo, status, origem (`xml_regex` / `erp_odbc` / `manual`), data e responsável.
  - Bloco "Informações complementares" (infCpl) recolhível.
  - Ações:
    - "Baixar XML", via `download-invoice-xml` (signed URL de 60s).
    - "Reprocessar" (somente admin).
    - "Efetivar entrada" (fase futura).
- **Estados:**
  - Vazio: nota sem itens ou impostos mostra "Nenhum item/imposto no XML" dentro da aba.
  - Carregando: skeleton dos cards e das abas.
  - Erro:
    - Nota inexistente ou já com entrada: "Nota não encontrada ou já lançada no ERP", com link para a lista.
    - Falha no download: toast "Não foi possível gerar o link do XML".
    - Falha no reprocessamento: toast com o motivo.
- **Permissões:**
  - Todos os papéis ativos visualizam e baixam o XML.
  - `admin` vê o botão "Reprocessar".
  - Fase futura: "Efetivar entrada" (RPC `enter_invoice`) visível só para `entry_approver` e `admin`, habilitado apenas com os 4 status OK. Abre um diálogo de confirmação.

### Recebimento (`/recebimento`)
- **Rota:** `/recebimento` (`receiving`)
- **Propósito:** dar à equipe de recebimento uma visão das notas pendentes focada em fornecedor, itens e quantidades, para conferir a mercadoria que chega.
- **Seções da tela:**
  - Filtros rápidos: fornecedor, período e status "Chegou".
  - Busca por número da nota ou pedido.
  - Lista de notas pendentes, com:
    - Número/série, fornecedor, data de emissão e pedido de compra.
    - Coluna **Chegou** em destaque (badge maior).
  - Linha expansível inline com a tabela de itens: descrição, código, unidade e quantidade, para conferência física.
  - Link "Ver detalhe completo", que abre `/notas-pendentes/:id`.
  - Aviso informativo: "Na Fase 1 a coluna Chegou fica como Aguardando validação até a integração com o ERP."
- **Estados:**
  - Vazio: "Nenhuma nota aguardando recebimento."
  - Carregando: skeleton da lista; ao expandir uma nota, spinner na área de itens.
  - Erro: banner com "Tentar novamente"; falha ao carregar itens mostra erro dentro da linha expandida.
- **Permissões:**
  - Acessível a todos os papéis ativos; o item de menu aparece em destaque para `receiving`.
  - Sem ações de edição na Fase 1. A forma de marcar "Chegou" será definida na fase de integração.

### Resumo (`/resumo`)
- **Rota:** `/resumo` (`dashboard`)
- **Propósito:** mostrar em cards os números-chave das notas pendentes de entrada.
- **Seções da tela:**
  - Cards da RPC `get_dashboard_summary`:
    - Notas pendentes
    - Sem pedido de compra (Pedido Não OK)
    - Valor total pendente (R$)
    - Importadas hoje
  - Cada card é clicável e leva a `/notas-pendentes` com o filtro correspondente (ex.: Pedido = Não OK).
  - Indicação de horário da última atualização.
- **Estados:**
  - Vazio: cards com 0 e a mensagem "Ainda não há notas importadas".
  - Carregando: skeleton nos 4 cards.
  - Erro: "Não foi possível carregar o resumo" com botão de recarregar.
- **Permissões:** todos os papéis ativos, sem diferença de conteúdo.

### Fornecedores (`/fornecedores`)
- **Rota:** `/fornecedores` (`suppliers`)
- **Propósito:** listar os fornecedores identificados nos XMLs com a quantidade de notas pendentes de cada um.
- **Seções da tela:**
  - Busca por razão social, fantasia ou CNPJ (índice trigram).
  - Tabela com as colunas:
    - Razão social e fantasia
    - CNPJ
    - Cidade/UF
    - Quantidade de notas pendentes
    - Código ERP ("—" até a fase futura)
  - Ação "Ver notas", que abre `/notas-pendentes?fornecedor=:id`.
- **Estados:**
  - Vazio: "Nenhum fornecedor identificado ainda. Eles são criados automaticamente na importação dos XMLs."
  - Carregando: skeleton da tabela.
  - Erro: banner com "Tentar novamente".
- **Permissões:** todos os papéis ativos (somente leitura).

### Importações (`/admin/importacoes`)
- **Rota:** `/admin/importacoes` (`admin-imports`)
- **Propósito:** permitir que o Administrador de TI acompanhe cada varredura da pasta compartilhada e o resultado arquivo a arquivo.
- **Seções da tela:**
  - Seletor de período (7/30/90 dias), que vale para o gráfico e para a lista.
  - Gráfico de barras empilhadas por dia (RPC `get_import_stats`), com opção de ver em tabela: importados, duplicados, rejeitados e com erro.
  - Lista de batches (`xml_import_batches`), com as colunas:
    - Agente
    - Início e fim
    - Arquivos encontrados
    - Importados, duplicados, rejeitados e com erro
  - Atualização em tempo real via Realtime.
  - Drawer de detalhe do batch com os logs (`xml_import_logs`):
    - Nome do arquivo, chave de acesso e tipo (NF-e/evento).
    - Status e motivo (ex.: "Destinatário diferente do CNPJ da empresa", "XML inválido").
    - Link para a nota quando importada.
  - Filtro de logs por status e busca por nome de arquivo ou chave.
- **Estados:**
  - Vazio: "Nenhuma varredura registrada neste período. Verifique se o agente local está instalado e online em /admin/agentes."
  - Carregando: skeleton no gráfico e na tabela.
  - Erro: banner com "Tentar novamente".
- **Permissões:** somente `admin`. Os demais papéis não veem o menu Admin e, se acessarem a URL, veem a tela "Acesso restrito ao TI".

### Usuários (`/admin/usuarios`)
- **Rota:** `/admin/usuarios` (`admin-users`)
- **Propósito:** convidar colaboradores de todos os departamentos e gerenciar papel e status de cada conta.
- **Seções da tela:**
  - Botão "Convidar usuário", que abre um modal com e-mail, nome, departamento (compras, fiscal, financeiro, recebimento, outros) e papel. Chama `admin-invite-user`.
  - Tabela de usuários, com as colunas:
    - Nome, e-mail e departamento
    - Papel (select inline)
    - Ativo (switch)
    - Data de criação
  - Papel e ativação são salvos via RPC `set_user_role`.
  - Filtros por papel, departamento e status.
  - Indicação "Convite pendente" para quem ainda não definiu a senha.
- **Estados:**
  - Vazio: "Só você por aqui. Convide os departamentos para acessar o painel."
  - Carregando: skeleton da tabela; spinner no modal ao enviar o convite.
  - Erro:
    - E-mail já cadastrado ou falha no envio: mensagem no modal.
    - Falha ao alterar papel: toast e reversão do valor.
    - O admin não pode desativar a si mesmo (switch bloqueado).
- **Permissões:** somente `admin`.

### Agentes (`/admin/agentes`)
- **Rota:** `/admin/agentes` (`admin-agents`)
- **Propósito:** cadastrar o `nfe-local-agent` da rede interna, gerar sua chave e monitorar se está online.
- **Seções da tela:**
  - Botão "Novo agente", que abre um modal com o nome e chama `admin-create-agent`.
  - Modal de chave gerada:
    - Exibe a chave em texto uma única vez, com botão copiar.
    - Alerta: "Guarde agora, ela não será exibida novamente".
  - Tabela de agentes:
    - Nome e hostname
    - Versão
    - Último heartbeat (tempo relativo)
    - Status online (heartbeat < 15 min) ou offline
    - Ativo (switch)
  - Banner de alerta quando um agente ativo está sem heartbeat há mais de 15 minutos.
  - Últimas quedas: as 10 mais recentes registradas por `cron_mark_stale_agents`.
  - Em todas as telas, o item Agentes do menu mostra "Offline" para o admin (no celular, um ponto no botão do menu).
  - Bloco de ajuda: como configurar o agente com a URL das Edge Functions e o header `x-agent-key`.
- **Estados:**
  - Vazio: "Nenhum agente cadastrado. Cadastre o agente local para começar a importar os XMLs da pasta compartilhada."
  - Carregando: skeleton da tabela.
  - Erro: falha ao gerar a chave mostra erro no modal; falha na listagem mostra banner com "Tentar novamente".
- **Permissões:** somente `admin`.

### Configurações (`/admin/configuracoes`)
- **Rota:** `/admin/configuracoes` (`admin-settings`)
- **Propósito:** editar CNPJ e nome da empresa, pasta compartilhada monitorada, regex do pedido de compra e intervalo de varredura.
- **Seções da tela:**
  - Formulário "Empresa": CNPJ (máscara e validação de dígitos) e razão social.
  - Formulário "Importação":
    - Caminho da pasta compartilhada (ex.: `\\servidor\xml_nfe`).
    - Intervalo de varredura em segundos.
  - Formulário "Pedido de compra":
    - Campo da regex (padrão `pedido\s*de\s*compra\s*:?\s*(\d{2}\s*/\s*\d{6})`).
    - Área de teste: o admin cola um texto e vê se o padrão encontra `XX/XXXXXX`.
  - Botão "Salvar", via RPC `update_company_settings` (grava em `audit_logs`).
  - Após alterar a regex, aviso sugerindo "Reprocessar notas" com `reprocess-invoice-xml`.
- **Estados:**
  - Vazio: sem cadastro da empresa, aviso para preencher os dados; o primeiro salvamento cria o registro.
  - Carregando: skeleton dos formulários; ao salvar, botão com spinner.
  - Erro:
    - Validação de campo: CNPJ inválido, regex inválida, intervalo fora de 30 a 3600 s.
    - Falha ao salvar: toast de erro.
- **Permissões:** somente `admin`.

### Minha conta (`/minha-conta`)
- **Rota:** `/minha-conta` (`my-account`)
- **Propósito:** permitir que cada usuário atualize nome e departamento e troque a senha.
- **Seções da tela:**
  - Card de perfil:
    - Nome e departamento (editáveis).
    - E-mail e papel (somente leitura, com o rótulo do papel).
  - Card "Alterar senha": nova senha e confirmação.
  - Botão "Sair".
- **Estados:**
  - Vazio: departamento não informado aparece com placeholder "Informe seu departamento".
  - Carregando: skeleton dos cards; botões com spinner ao salvar.
  - Erro: senhas diferentes ou fracas mostram erro de campo; falha ao salvar mostra toast.
- **Permissões:** todos os papéis ativos, cada um apenas o próprio perfil. Papel e status só podem ser alterados pelo `admin` em `/admin/usuarios` (trigger `protect_profile_role`).

---

## Navegação por papel

| Menu | viewer | receiving | entry_approver | admin |
|---|---|---|---|---|
| Notas pendentes | ✔ | ✔ | ✔ | ✔ |
| Recebimento | ✔ | ✔ (destaque) | ✔ | ✔ |
| Resumo | ✔ | ✔ | ✔ | ✔ |
| Fornecedores | ✔ | ✔ | ✔ | ✔ |
| Admin (Importações, Usuários, Agentes, Configurações) | — | — | — | ✔ |
| Minha conta | ✔ | ✔ | ✔ | ✔ |