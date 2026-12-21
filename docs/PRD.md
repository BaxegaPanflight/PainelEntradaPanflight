# PRD — Painel de Entrada de Notas Fiscais (XML → ERP)

## 1. Contexto
A empresa mantém uma pasta compartilhada na rede interna com todos os XMLs de NF-e emitidos para o seu CNPJ, mas não existe uma visão consolidada de quais notas ainda não tiveram entrada no ERP. O **Painel de Entrada de Notas Fiscais** lê automaticamente esses XMLs e monta uma lista clean com os dados das notas. A lista traz as colunas de status **Fornecedor**, **Pedido de compra localizado**, **Impostos** e **Chegou** (OK / Não OK). O painel é acessado via web por todos os departamentos, inclusive o recebimento, com vários usuários simultâneos. A Fase 1 entrega a importação e a exibição. A conferência com o ERP via ODBC virá numa fase futura, por meio de um agente local, já que o ERP só é acessível pela rede interna.

**Caminho de construção:** backend Supabase e frontend Lovable + Supabase. O painel da Fase 1 é basicamente lista, filtros e detalhe, cenário em que o Lovable entrega mais rápido. O único código obrigatório é o agente local (`nfe-local-agent`), mantido pelo TI, que já tem acesso ODBC na própria máquina.

## 2. Problema
- Hoje a entrada de nota fiscal depende de alguém abrir XML por XML na pasta compartilhada para descobrir o que falta lançar no ERP.
- Não há forma rápida de saber se a nota tem o texto "Pedido de compra: XX/XXXXXX", se o fornecedor e os impostos estão corretos ou se a mercadoria chegou.
- Compras, fiscal, financeiro e recebimento não compartilham a mesma visão das pendências, o que gera retrabalho e atraso na entrada.
- O ERP e a pasta só estão disponíveis na rede interna. Por isso o usuário indicou que "será necessário um agente" para levar os dados até um painel web.

## 3. Objetivos
1. Importar automaticamente 100% dos XMLs válidos da pasta compartilhada em até 5 minutos após o arquivo ser salvo.
2. Exibir em um único painel web todas as notas pendentes de entrada, com as 4 colunas de status já criadas na Fase 1.
3. Identificar por regex o "Pedido de compra: XX/XXXXXX" em cada XML e sinalizar como Não OK as notas sem pedido.
4. Dar acesso individual e simultâneo a todos os departamentos, incluindo o recebimento.
5. Deixar a arquitetura (agente local + Edge Functions) pronta para plugar a validação via ODBC sem refazer o painel.

## 4. Personas

**Carla — Analista de Compras (Usuário dos departamentos / consulta)**
- **Dor:** não sabe quais notas dos seus pedidos ainda estão sem entrada nem quais vieram sem número de pedido.
- **Objetivo:** filtrar as notas por fornecedor ou pedido e resolver as pendências rapidamente.
- **Citação:** "Quero bater o olho e ver quais notas vieram sem pedido de compra."

**Jorge — Conferente do Recebimento (Equipe de recebimento)**
- **Dor:** recebe a mercadoria sem ter os itens da nota em mãos para conferir.
- **Objetivo:** consultar itens e quantidades das notas pendentes e acompanhar a coluna Chegou.
- **Citação:** "Quando o caminhão encosta, preciso ver na hora o que tem na nota."

**Rafael — Analista de TI (Administrador de TI)**
- **Dor:** tem os XMLs na pasta e o ODBC na máquina, mas nenhuma ferramenta que una as duas coisas.
- **Objetivo:** configurar a pasta monitorada, liberar usuários, acompanhar as importações e, depois, ligar o agente ao ERP.
- **Citação:** "Primeiro quero a importação rodando limpa; o ERP eu conecto depois."

**Fernanda — Supervisora Fiscal (Usuário autorizado a efetivar entrada, fase futura)**
- **Dor:** precisa garantir que só entrem no ERP as notas com tudo validado.
- **Objetivo:** efetivar a entrada apenas das notas com as 4 colunas em OK.
- **Citação:** "Só lanço quando fornecedor, pedido, impostos e chegada estiverem OK."

## 5. Requisitos funcionais

### Importação automática
- **RF-01:** O sistema deve permitir que o Administrador de TI defina a pasta compartilhada a ser monitorada e o intervalo de varredura (`company_settings`).
- **RF-02:** O sistema deve permitir que o agente local identifique automaticamente novos XMLs salvos na pasta compartilhada e os envie ao painel (`agent-ingest-xml`).
- **RF-03:** O sistema deve permitir que o agente local extraia de cada XML número, série, chave de acesso, fornecedor, data de emissão, valor total, impostos e itens.
- **RF-04:** O sistema deve permitir que o agente local busque em todo o conteúdo do XML o padrão "Pedido de compra: XX/XXXXXX" via regex, ignorando maiúsculas/minúsculas e espaços extras.
- **RF-05:** O sistema deve permitir que, ao encontrar o padrão, o agente local registre o número do pedido e marque a coluna Pedido como OK. Se o padrão não for encontrado, a coluna deve exibir Não OK.
- **RF-06:** O sistema deve permitir que o agente local publique a nota importada na lista de pendentes com as colunas Fornecedor, Pedido, Impostos e Chegou. Fornecedor, Impostos e Chegou devem aparecer como "Aguardando validação".
- **RF-07:** O sistema deve permitir que o agente local descarte duplicidades pela mesma chave de acesso ou pelo hash do arquivo.
- **RF-08:** O sistema deve permitir que o agente local registre como rejeitados os XMLs cujo destinatário não seja o CNPJ da empresa.
- **RF-09:** O sistema deve permitir que o agente local registre eventos (cancelamento, carta de correção) sem listá-los como pendentes. O cancelamento deve retirar a nota da lista.

### Usuário dos departamentos
- **RF-10:** O sistema deve permitir que o usuário dos departamentos faça login individual pelo navegador.
- **RF-11:** O sistema deve permitir que o usuário dos departamentos visualize a lista clean das notas pendentes de entrada, atualizada em tempo real.
- **RF-12:** O sistema deve permitir que o usuário dos departamentos filtre e busque por fornecedor, número da nota, data de emissão, número do pedido e status (OK / Não OK / Aguardando).
- **RF-13:** O sistema deve permitir que o usuário dos departamentos abra o detalhe da nota com cabeçalho, itens, impostos, pedido extraído (com o trecho encontrado) e histórico de validações.
- **RF-14:** O sistema deve permitir que o usuário dos departamentos baixe o XML original da nota.
- **RF-15:** O sistema deve permitir que o usuário dos departamentos visualize um resumo com o total de pendentes, as notas sem pedido, o valor pendente e as notas importadas hoje.

### Equipe de recebimento
- **RF-16:** O sistema deve permitir que a equipe de recebimento acesse uma visão das notas pendentes com foco em fornecedor, itens e quantidades.
- **RF-17:** O sistema deve permitir que a equipe de recebimento expanda os itens da nota para conferir com a mercadoria recebida.
- **RF-18:** O sistema deve permitir que a equipe de recebimento acompanhe a coluna Chegou em destaque.

### Administrador de TI
- **RF-19:** O sistema deve permitir que o Administrador de TI consulte o histórico de importações: arquivos lidos, importados, duplicados, rejeitados e com erro, cada um com o motivo.
- **RF-20:** O sistema deve permitir que o Administrador de TI convide usuários por e-mail, defina departamento e papel e ative ou desative contas.
- **RF-21:** O sistema deve permitir que o Administrador de TI cadastre agentes locais, gere a chave do agente e monitore o heartbeat (online/offline).
- **RF-22:** O sistema deve permitir que o Administrador de TI ajuste a regex do pedido de compra e reprocesse XMLs já importados.

### Fase futura
- **RF-23 (fase futura):** O sistema deve permitir que o agente local consulte o ERP via ODBC e atualize as colunas Fornecedor, Pedido, Impostos e Chegou.
- **RF-24 (fase futura):** O sistema deve permitir que o agente local remova da lista de pendentes as notas que já tiveram entrada no ERP.
- **RF-25 (fase futura):** O sistema deve permitir que o usuário autorizado efetive a entrada de uma nota com as 4 validações em OK, registrando o autor em auditoria.

## 6. Requisitos não-funcionais

### Performance
- A lista paginada deve carregar em menos de 2 segundos para até 10 mil notas, com índices por status e data.
- O processamento de cada XML deve levar menos de 3 segundos.

### Concorrência
- O painel deve suportar vários usuários simultâneos, com atualização via Supabase Realtime e sem recarregar a página.

### Disponibilidade
- Painel hospedado em Supabase e Lovable, com meta de 99% em horário comercial.
- Se o agente ficar mais de 15 minutos sem heartbeat, deve ser gerado um alerta no painel admin.

### Segurança
- Cadastro público desabilitado; acesso somente por convite.
- RLS em todas as tabelas.
- Bucket `nfe-xml` privado, com download por URL assinada válida por 60 segundos.
- O agente se autentica com chave própria (armazenada como hash) e usa apenas HTTPS de saída. Nenhuma porta do ERP fica exposta à internet.
- Auditoria de alterações de papel, de configurações e (futuramente) da efetivação de entrada.

### LGPD
- O sistema trata dados de fornecedores pessoa jurídica e os nomes e e-mails dos colaboradores.
- O acesso aos dados é restrito a usuários internos autenticados.
- Os colaboradores desativados perdem acesso imediatamente.

### Custo
- Supabase Free na Fase 1, com migração para o Pro (R$125/mês) se o armazenamento passar de 500MB.
- Lovable Pro: R$95/mês durante a construção.
- Sem custo de APIs de IA, pois a extração é feita por regex.

## 7. Métricas de sucesso
1. **Cobertura da importação:** 100% dos XMLs válidos da pasta aparecem no painel em até 5 minutos, com zero duplicidades por chave de acesso.
2. **Precisão da regex:** pelo menos 98% de acerto na detecção do "Pedido de compra: XX/XXXXXX", conferido por amostragem de 100 notas.
3. **Adoção:** pelo menos 4 departamentos (compras, fiscal, financeiro e recebimento) com usuários ativos semanais no primeiro mês.
4. **Tempo de identificação:** o tempo para identificar as notas pendentes cai de abrir XMLs manualmente para menos de 1 minuto pelo painel.
5. **Saúde da importação:** taxa de erro de importação abaixo de 2%, com 100% dos erros exibindo o motivo.

## 8. Fora de escopo
- Conexão ODBC com o ERP e validação real de Fornecedor, Pedido, Impostos e Chegou (fase futura).
- Remoção automática das notas já lançadas no ERP (fase futura).
- Efetivação da entrada pelo painel e o perfil de aprovador funcional (fase futura).
- Interpretação de texto livre com IA; na Fase 1 a extração é apenas por regex.
- Notificações por WhatsApp, e-mail ou push, conforme a resposta "Só web interna".
- Marcação manual da coluna Chegou (a forma será definida na fase de integração).
- Integração com SEFAZ ou download automático de XMLs fora da pasta compartilhada.
- Aplicativo mobile nativo.