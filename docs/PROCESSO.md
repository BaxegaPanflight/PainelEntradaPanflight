# Painel de Entrada de Notas Fiscais (XML → ERP)

## 1. Visão geral
O **Painel de Entrada de Notas Fiscais** resolve um problema concreto da empresa: hoje existe uma pasta compartilhada com todos os XMLs emitidos para o CNPJ da empresa, mas não há uma visão clara de quais notas ainda não tiveram entrada no ERP. O painel lê automaticamente os XMLs dessa pasta compartilhada, organiza todas as notas de forma limpa e destaca, em colunas de status, o que já foi conferido: **Fornecedor**, **Pedido de compra localizado**, **Impostos** e **Chegou** (OK / Não OK). Ele é usado por todos os departamentos, inclusive a equipe de recebimento, com vários usuários ao mesmo tempo. Como você definiu, a **Fase 1** entrega a importação dos XMLs, a exibição dos dados e as colunas já criadas; a conferência com o ERP será ligada numa fase futura, por meio de um agente local que acessa o ERP a partir da rede interna.

## 2. Papéis de usuário
- **Usuário dos departamentos (consulta)**: qualquer colaborador de compras, fiscal, financeiro ou outros setores que consulta as notas pendentes e o status de cada validação.
- **Equipe de recebimento**: confere no painel as notas das mercadorias que estão chegando e acompanha a coluna "Chegou".
- **Administrador de TI (você)**: configura a pasta compartilhada monitorada, acompanha as importações e, na fase futura, mantém o agente local que conversa com o ERP.
- **Usuário autorizado a efetivar entrada (fase futura)**: perfil com direito de acesso específico para efetivar a entrada da nota, conforme você indicou que "pode ser futuramente".

## 3. Processo passo a passo por papel

### Importação automática (acontece sem intervenção humana)
1. Um novo XML emitido para o CNPJ da empresa é salvo na pasta compartilhada.
2. O Painel de Entrada de Notas Fiscais identifica o arquivo novo na pasta.
3. O painel lê o XML e extrai os dados da nota (número, série, chave de acesso, emitente/fornecedor, data de emissão, valor total, impostos e itens).
4. O painel procura em todo o conteúdo do XML o texto no padrão **"Pedido de compra: XX/XXXXXX"**.
5. Se encontrar, registra o número do pedido; se não encontrar, a coluna **Pedido de compra localizado** fica como **Não OK**.
6. A nota passa a aparecer na lista de **notas pendentes de entrada**, com as colunas Fornecedor, Pedido, Impostos e Chegou visíveis.
7. Se o mesmo XML (mesma chave de acesso) aparecer de novo na pasta, ele não é duplicado.

### Usuário dos departamentos (consulta)
1. Acessa o painel interno pelo navegador e faz login.
2. Vê a lista limpa das notas que ainda não tiveram entrada no ERP.
3. Filtra ou busca por fornecedor, número da nota, data de emissão, número do pedido ou status (OK / Não OK).
4. Abre o detalhe de uma nota para ver dados completos, itens, impostos e o pedido de compra extraído.
5. Identifica rapidamente, pelas colunas Não OK, quais notas têm pendência (ex.: sem pedido de compra) e trata a pendência com o setor responsável fora do painel.

### Equipe de recebimento
1. Faz login no painel.
2. Filtra as notas pendentes para ver o que está para chegar.
3. Consulta os itens da nota para conferir com a mercadoria recebida.
4. Acompanha a coluna **Chegou** (na Fase 1 a coluna já existe; a forma de marcá-la/validá-la será definida na fase de integração).

### Administrador de TI
1. Define qual pasta compartilhada o painel deve monitorar.
2. Acompanha um registro de importações: quantos XMLs foram lidos, quais falharam (arquivo corrompido ou que não é nota fiscal) e por quê.
3. Cadastra e libera o acesso dos usuários dos departamentos.
4. **Fase futura**: instala e mantém o agente local na rede interna, que consulta o ERP e atualiza as colunas Fornecedor, Pedido, Impostos e Chegou, além de remover da lista as notas que já tiveram entrada.

### Usuário autorizado a efetivar entrada (fase futura)
1. Faz login com perfil de permissão específico.
2. Abre uma nota com todas as validações em OK.
3. Efetiva a entrada; a nota sai da lista de pendentes.

## 4. Regras de negócio
- Origem das notas: apenas XMLs da pasta compartilhada configurada são importados.
- Escopo das notas: somente XMLs emitidos para o CNPJ da empresa entram no painel; os demais são ignorados e registrados como rejeitados.
- Lista principal: exibe apenas notas que ainda não tiveram entrada no ERP.
- Duplicidade: a mesma nota (mesma chave de acesso) só aparece uma vez, mesmo que o XML seja copiado novamente.
- Pedido de compra: a busca é feita em todo o conteúdo do XML pelo padrão "Pedido de compra: XX/XXXXXX"; se encontrado, mostra o número e a coluna fica OK na Fase 1; se não encontrado, a coluna mostra Não OK.
- Extração: na Fase 1 a leitura do pedido é feita apenas por padrão de texto fixo, sem interpretação de texto livre.
- Colunas Fornecedor, Impostos e Chegou: existem desde a Fase 1, mas ficam como "Aguardando validação" até a integração com o ERP.
- Validação com o ERP: só ocorre a partir da fase futura, via agente local na rede interna, pois o ERP não é acessível diretamente de fora.
- Acesso: todos os departamentos, incluindo recebimento, podem consultar o painel; vários usuários simultâneos são suportados.
- Efetivar entrada: ação restrita a usuários com direito específico (fase futura).
- Uso: somente interno via web; não há notificações por WhatsApp ou e-mail.

## 5. Suposições assumidas
- SUPOSIÇÃO: Todos os usuários precisam fazer login individual, mesmo na Fase 1 em que todos têm o mesmo nível de acesso (consulta).
- SUPOSIÇÃO: Na Fase 1, encontrar o padrão "Pedido de compra: XX/XXXXXX" já marca a coluna como OK; na fase futura, OK passará a significar que o pedido também existe no ERP.
- SUPOSIÇÃO: Na Fase 1, as colunas Fornecedor, Impostos e Chegou aparecem com status neutro ("Aguardando validação"), e não como Não OK, para não gerar falsos alertas.
- SUPOSIÇÃO: Na Fase 1, como ainda não há conexão com o ERP, todas as notas importadas aparecem como pendentes de entrada.
- SUPOSIÇÃO: O padrão do pedido é sempre "XX/XXXXXX" (2 dígitos, barra, 6 dígitos), e a busca ignora diferenças de maiúsculas/minúsculas e espaços extras.
- SUPOSIÇÃO: O mesmo agente local que acessará o ERP também ficará responsável por levar os XMLs da pasta compartilhada (rede interna) até o painel.
- SUPOSIÇÃO: O administrador de TI é quem cadastra e libera os usuários.
- SUPOSIÇÃO: Notas canceladas e eventos (cartas de correção, cancelamentos) não fazem parte da Fase 1; se aparecerem na pasta, são registradas mas não listadas como pendentes.