$ErrorActionPreference = 'Stop'
$pluginRoot = Split-Path $PSScriptRoot -Parent
& node --test (Join-Path $pluginRoot 'test/*.test.ts')
if ($LASTEXITCODE -ne 0) { throw 'Fallaron las pruebas del gestor' }
Write-Host 'Pruebas unitarias aprobadas. No prueban la distribución visual de OpenCode.'
