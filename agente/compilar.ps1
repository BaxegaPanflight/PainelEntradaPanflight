# Compila o agente com o compilador C# que já vem no Windows. Não baixa nada.
param([Parameter(Mandatory)][string]$Saida)
$ErrorActionPreference = 'Stop'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$release = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full' -ErrorAction SilentlyContinue).Release
if (-not (Test-Path $csc) -or $release -lt 528040) { throw 'Este Windows não tem o .NET Framework 4.8. Instale-o pelo Windows Update e tente de novo.' }
$fontes = (Get-ChildItem (Join-Path $PSScriptRoot 'src') -Filter *.cs).FullName
& $csc /nologo /codepage:65001 /utf8output /optimize+ /platform:x64 /target:exe /warnaserror+ "/out:$Saida" `
    /r:System.ServiceProcess.dll /r:System.Security.dll /r:System.Net.Http.dll /r:System.Web.Extensions.dll $fontes
if ($LASTEXITCODE -ne 0) { throw 'Falha ao compilar o agente.' }
