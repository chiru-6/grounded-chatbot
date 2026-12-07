$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$runtime = Join-Path $PSScriptRoot 'node_modules/node/bin/node.exe'
if (-not (Test-Path -LiteralPath $runtime)) { $runtime = 'node' }
Write-Host 'Starting Grounded. Open http://127.0.0.1:5173/ in your browser.'
Write-Host 'Keep this window running. Press Ctrl+C to stop.'
& $runtime --env-file=.env.local scripts/run-framework.mjs dev
