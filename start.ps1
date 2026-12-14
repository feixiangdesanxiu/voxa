$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$python = Get-Command python -ErrorAction SilentlyContinue
if (-not $python) {
    $python = Get-Command py -ErrorAction SilentlyContinue
}
if (-not $python) {
    Write-Host "未找到 Python。请安装 Python 3.10 或更新版本后重试。" -ForegroundColor Red
    exit 1
}

if ($python.Name -eq "py.exe") {
    & $python.Source "serve.py"
} else {
    & $python.Source "serve.py"
}
