#Requires -RunAsAdministrator
<#
  Instala ou atualiza o agente como serviço do Windows.
    .\instalar.ps1 -Url https://xxxx.supabase.co/functions/v1     primeira instalação
    .\instalar.ps1                                                atualiza, mantendo endereço e chave
    .\instalar.ps1 -TrocarChave                                   pede uma chave nova
#>
param([string]$Url, [switch]$TrocarChave)
$ErrorActionPreference = 'Stop'
$nome = 'NfeLocalAgent'
$programa = Join-Path $env:ProgramFiles $nome
$dados = Join-Path $env:ProgramData $nome
$exe = Join-Path $programa 'nfe-local-agent.exe'
$ini = Join-Path $dados 'agente.ini'

function Invoke-Native([string]$Descricao, [scriptblock]$Comando) {
    $saida = & $Comando
    if ($LASTEXITCODE -ne 0) { throw "Falha ao $Descricao (código $LASTEXITCODE). $saida" }
}

# Chave digitada ou colada; se não servir, a que estiver copiada. Na janela oculta, Ctrl+V não cola: entra um caractere de controle.
function Read-AgentKey {
    $formato = '^nfa_[A-Za-z0-9_-]{43}$'
    for ($i = 1; $i -le 5; $i++) {
        $segura = Read-Host 'Copie a chave no painel (Agentes > Novo agente) e aperte Enter aqui' -AsSecureString
        $ponteiro = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura)
        try { $digitada = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ponteiro).Trim() }
        finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ponteiro) }
        if ($digitada -cmatch $formato) { return $digitada }
        $copiada = "$(Get-Clipboard -Raw -ErrorAction SilentlyContinue)".Trim()
        if ($copiada -cmatch $formato) { return $copiada }
        Write-Host 'Não encontrei a chave. Ela começa com nfa_ e tem 47 caracteres. Copie de novo no painel e volte aqui.' -ForegroundColor Yellow
    }
    throw 'A chave não foi informada. Execute de novo.'
}

if (-not $Url -and (Test-Path $ini)) {
    $Url = (Get-Content $ini -Encoding UTF8 | Where-Object { $_ -match '^\s*url\s*=' } | Select-Object -First 1) -replace '^\s*url\s*=\s*', ''
}
if (-not $Url) { throw 'Informe o endereço que aparece na tela Agentes do painel: .\instalar.ps1 -Url https://...' }

Write-Host '1/4 Compilando...'
$novo = Join-Path ([IO.Path]::GetTempPath()) "nfe-local-agent-$PID.exe"
& (Join-Path $PSScriptRoot 'compilar.ps1') -Saida $novo

Write-Host '2/4 Registrando o serviço...'
$servico = Get-Service $nome -ErrorAction SilentlyContinue
if ($servico -and $servico.Status -ne 'Stopped') {
    Stop-Service $nome
    $servico.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(60))
}
New-Item -ItemType Directory -Force $programa | Out-Null
Copy-Item $novo $exe -Force
Remove-Item $novo
if (-not $servico) {
    New-Service -Name $nome -BinaryPathName "`"$exe`"" -DisplayName 'Agente do Painel de Entrada de NF' `
        -Description 'Lê a pasta dos XMLs de NF-e e envia as notas novas ao painel.' -StartupType Automatic | Out-Null
    # Conta própria do serviço, sem senha e sem direitos de administrador. Na rede, ela é o computador (DOMINIO\COMPUTADOR$).
    # Só na criação: uma atualização mantém a conta que o TI tiver escolhido.
    Invoke-Native 'definir a conta do serviço' { sc.exe config $nome obj= "NT SERVICE\$nome" }
}
Invoke-Native 'configurar o início' { sc.exe config $nome start= delayed-auto }
Invoke-Native 'configurar a identidade do serviço' { sc.exe sidtype $nome unrestricted }
Invoke-Native 'configurar o reinício em caso de falha' { sc.exe failure $nome reset= 86400 actions= restart/60000/restart/60000/restart/300000 }

Write-Host '3/4 Guardando a configuração...'
New-Item -ItemType Directory -Force $dados | Out-Null
# Só o sistema, os administradores e o próprio serviço abrem esta pasta (S-1-5-18 e S-1-5-32-544).
Invoke-Native 'proteger a pasta de dados' { icacls.exe $dados /setowner '*S-1-5-32-544' /Q }
Invoke-Native 'proteger a pasta de dados' { icacls.exe $dados /reset /T /Q }
Invoke-Native 'proteger a pasta de dados' {
    icacls.exe $dados /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' "NT SERVICE\${nome}:(OI)(CI)M" /Q
}
$temChave = Test-Path (Join-Path $dados 'chave.bin')
if ($TrocarChave -or -not $temChave -or $PSBoundParameters.ContainsKey('Url')) {
    $OutputEncoding = [Text.Encoding]::ASCII
    Read-AgentKey | & $exe --configurar $Url
    if ($LASTEXITCODE -ne 0) { throw 'A configuração não foi salva. Execute de novo.' }
}

Write-Host '4/4 Iniciando...'
$inicio = Get-Date
Start-Service $nome
Start-Sleep -Seconds 8
$log = Join-Path $dados ('logs\agente-{0:yyyy-MM-dd}.log' -f (Get-Date))
if (Test-Path $log) {
    Get-Content $log -Encoding UTF8 | Where-Object { $_.Length -ge 19 -and $_.Substring(0, 19) -ge $inicio.ToString('yyyy-MM-dd HH:mm:ss') }
}
Write-Host ''
Write-Host "Serviço: $((Get-Service $nome).Status). Registro em $dados\logs"
Write-Host 'Confira na tela Agentes do painel se ele aparece como Online.'
