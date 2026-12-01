$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$viteCli = Join-Path $PSScriptRoot 'node_modules\vite\bin\vite.js'
if (-not (Test-Path -LiteralPath $viteCli -PathType Leaf)) {
  throw 'Vite is not installed. Run npm install from the project folder first.'
}
$nodePath = $env:CODEX_MCP_NODE_PATH
if (-not $nodePath) { $nodeCommand = Get-Command node -ErrorAction SilentlyContinue; if ($nodeCommand) { $nodePath = $nodeCommand.Source } }
if (-not $nodePath) { throw 'Node.js was not found. Install Node.js 22 or newer, then retry.' }
Write-Host 'عروض Vite preview: http://127.0.0.1:4174'
& $nodePath $viteCli --host 0.0.0.0 --port 4174 --strictPort
exit $LASTEXITCODE
