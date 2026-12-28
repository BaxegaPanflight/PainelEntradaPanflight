# Testes pendentes (a fazer com dados reais)

O desenvolvimento seguiu com dados fictícios. Os itens abaixo dependem da empresa e precisam ser feitos antes da entrada em produção.
Marque com `[x]` ao concluir.

## Cadastro e acesso
- [ ] Salvar CNPJ, razão social e pasta dos XMLs em **Configurações**.
- [ ] Colar o texto de uma nota real no teste do pedido de compra e conferir se o número é encontrado.
- [x] Criar o primeiro agente em **Agentes** e guardar a chave (aparece uma única vez).
- [ ] Desativar e reativar o agente pelo painel.
- [ ] Entrar com um usuário que não é administrador e confirmar que o menu Admin não aparece.

## Instalação do agente
- [ ] Escolher o computador sempre ligado e dar a ele leitura na pasta dos XMLs.
- [x] Rodar `instalar.ps1` (guia em `agente/LEIA-ME.md`) e ver o agente **Online** no painel. Feito em 27/12/2026 em um computador de teste; repetir no computador definitivo.
- [x] Reiniciar o computador e confirmar que o agente volta sozinho. Feito em 28/12/2026 no computador de teste: voltou em cerca de 3 minutos.
- [ ] Desligar a rede por alguns minutos e confirmar que ele retoma os envios.
- [ ] Parar o serviço por 20 minutos: o menu deve mostrar **Agentes: Offline** e a queda deve aparecer em **Últimas quedas**.

## Importação dos XMLs
- [ ] Nota comum, com pedido de compra: conferir fornecedor, itens, impostos e total com o DANFE.
- [ ] Nota sem pedido de compra: deve entrar com o pedido "não ok".
- [ ] Nota cancelada (nota e evento): não deve aparecer entre as pendentes.
- [ ] Nota emitida para outro CNPJ: deve ser rejeitada.
- [ ] Mesmo arquivo enviado duas vezes: deve aparecer uma vez só.
- [ ] Varredura completa da pasta real, com o agente instalado.

## Notas pendentes
- [ ] Com o agente instalado, colocar um XML na pasta e clicar em **Atualizar agora**: a nota deve aparecer em poucos segundos e o horário da última atualização deve mudar. Em 28/12/2026 o botão leu a pasta e o horário mudou; falta repetir com um XML novo na pasta.
- [ ] Deixar a tela aberta em dois computadores e importar uma nota: ela deve aparecer nos dois em até 5 segundos, sem recarregar.
- [ ] Buscar uma nota real por número, chave, fornecedor e pedido.

## Detalhe da nota
- [ ] Comparar itens, impostos e totais de uma nota real com o DANFE.
- [ ] Clicar em **Baixar XML** e abrir o arquivo baixado.

## Recebimento, Resumo e Fornecedores
- [ ] No tablet da empresa (deitado e em pé): tocar em uma nota de **Notas pendentes** e de **Recebimento** e conferir se abre a nota certa. Só foi testado em simulação, não em um aparelho.
- [ ] Com o tablet sem internet: deve aparecer "Não foi possível conectar" com o botão **Tentar novamente**.
- [ ] Com a equipe de recebimento: abrir uma nota real no tablet e conferir itens e quantidades com a mercadoria.
- [ ] Conferir os quatro números do Resumo com a lista de notas pendentes.
- [ ] Buscar um fornecedor real por nome e por CNPJ.

## Importações e Reprocessar
- [ ] Com o agente rodando, acompanhar uma varredura em **Importações** e conferir os contadores com os arquivos da pasta.
- [ ] Abrir **Ver arquivos** e conferir o motivo de um arquivo rejeitado.
- [ ] No detalhe de uma nota real, clicar em **Reprocessar** e conferir a linha nova no histórico.
- [ ] Mudar o padrão do pedido em **Configurações**, reprocessar as notas e conferir os pedidos encontrados.

## Limpeza
- [ ] Apagar os 9 arquivos fictícios do teste de 22/12/2026: Supabase > Storage > `nfe-xml`, pastas `nfe`, `events` e `rejected`.
  Fazer isso **antes** de importar notas reais, porque elas usam as mesmas pastas.
