# Agente local (`nfe-local-agent`)

Serviço do Windows que lê a pasta dos XMLs e envia as notas novas ao painel. Ele **só lê** a pasta: nunca altera, move ou apaga arquivos.

## Antes de instalar
- Um computador ou servidor **sempre ligado**, com Windows 10/11 ou Server 2019 ou mais novo (64 bits), que acesse a pasta dos XMLs.
- .NET Framework 4.8. Windows 11 e Server 2022 já trazem; nos demais, vem pelo Windows Update.
- Saída HTTPS (porta 443) liberada para o endereço que aparece na tela **Agentes**. Nenhuma porta de entrada é aberta.
- No painel: CNPJ, razão social e pasta salvos em **Configurações**. Use o caminho de rede (`\\servidor\xml_nfe`), não uma letra de unidade (`Z:`), porque serviços não enxergam unidades mapeadas.

## Instalar
1. Copie a pasta `agente` para o computador.
2. No painel, abra **Agentes > Novo agente** e copie a chave. Ela aparece uma única vez.
3. Abra o PowerShell **como administrador** dentro da pasta `agente` e execute, com o endereço da tela **Agentes**:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\instalar.ps1 -Url https://xxxx.supabase.co/functions/v1
   ```
4. Quando a chave for pedida, copie-a no painel e aperte **Enter** na janela: o instalador pega a chave copiada.
5. Confira se o agente aparece como **Online** na tela **Agentes** e se há uma varredura em **Importações**.

O instalador compila o programa no próprio computador, com o compilador que já vem no Windows. Nada é baixado.

## Permissão na pasta de rede
O serviço usa uma conta própria, sem senha e sem direitos de administrador. Na rede, ela se apresenta como o **computador**. Escolha uma opção:

- **Computador no domínio:** dê permissão de **leitura** na pasta (compartilhamento e segurança) para a conta `DOMINIO\COMPUTADOR$`.
- **Usuário do domínio:** em `services.msc`, abra **Agente do Painel de Entrada de NF > Propriedades > Logon**, informe um usuário que só leia a pasta e reinicie o serviço. Esse é o caminho quando o computador está fora do domínio ou a pasta fica em um NAS.

Se a permissão faltar, o agente aparece Online, mas nada é importado. O registro mostra "Não foi possível ler a pasta".

## Dia a dia
| Preciso | Como |
|---|---|
| Ver o que ele está fazendo | `C:\ProgramData\NfeLocalAgent\logs`, um arquivo por dia, guardado por 30 dias (abra como administrador) |
| Mudar a pasta ou o intervalo | Tela **Configurações** do painel. Vale na próxima varredura |
| Atualizar o agente | Copie a pasta `agente` nova e execute `instalar.ps1` sem `-Url` |
| Trocar a chave | Crie outro agente no painel, execute `instalar.ps1 -TrocarChave` e desative o antigo |
| Usar o proxy da empresa | Preencha `proxy=` em `C:\ProgramData\NfeLocalAgent\agente.ini` e reinicie o serviço |
| Remover | `desinstalar.ps1`. Com `-ApagarDados`, apaga também a chave e os registros |

## Como ele se comporta
- Lê os arquivos `.xml` da pasta e das subpastas, dos mais antigos para os mais novos, em lotes de até 500 e 5 envios por vez.
- Só abre uma varredura no painel quando há arquivo novo, então **Importações** não enche de leituras vazias.
- Atende na hora o botão **Atualizar agora** da tela Notas pendentes, sem abrir porta de entrada: ele mantém uma consulta em espera no painel.
- Espera 3 segundos depois da última alteração do arquivo, para não pegar um XML pela metade.
- Se a internet ou o painel caírem, tenta de novo sozinho.
- Um XML com erro só é reenviado quando o arquivo mudar ou depois de 24 horas. Arquivos acima de 5 MB são ignorados e ficam no registro.
- A cada 6 horas, e sempre que reinicia, confere todos os arquivos com o painel.
- A chave fica cifrada pelo Windows em `chave.bin`, e só funciona nesse computador.

## Para quem mantém o código
C# para .NET Framework 4.8, sem dependências externas. O compilador do Windows aceita C# 5, então não use recursos mais novos (`$""`, `?.`, `nameof`).

```powershell
node agente/testes/testar.mjs
```
Compila e testa com um painel simulado e pastas fictícias, sem instalar nada. Leva cerca de 35 segundos.
