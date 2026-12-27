#Requires -RunAsAdministrator
# Remove o serviço e o programa. Com -ApagarDados, remove também a chave e os registros.
param([switch]$ApagarDados)
$ErrorActionPreference = 'Stop'
$nome = 'NfeLocalAgent'
$servico = Get-Service $nome -ErrorAction SilentlyContinue
if ($servico) {
    if ($servico.Status -ne 'Stopped') {
        Stop-Service $nome
        $servico.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(60))
    }
    $saida = sc.exe delete $nome
    if ($LASTEXITCODE -ne 0) { throw "Falha ao remover o serviço (código $LASTEXITCODE). $saida" }
}
$programa = Join-Path $env:ProgramFiles $nome
if (Test-Path $programa) { Remove-Item $programa -Recurse -Force }
$dados = Join-Path $env:ProgramData $nome
if ($ApagarDados -and (Test-Path $dados)) { Remove-Item $dados -Recurse -Force }
Write-Host 'Agente removido. Desative-o também na tela Agentes do painel, para a chave deixar de valer.'
