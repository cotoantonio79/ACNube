param(
    [int]$Port = 8081,
    [string]$StorageDir = ""
)

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$envPath = Join-Path $projectRoot ".env"
$executable = Join-Path $projectRoot "backend\target\debug\acnube-backend.exe"

if (-not (Test-Path -LiteralPath $envPath)) {
    throw "Falta .env. Ejecuta primero scripts/setup-db.ps1."
}
if (-not (Test-Path -LiteralPath $executable)) {
    throw "Falta el backend compilado. Ejecuta: cargo build --manifest-path backend/Cargo.toml"
}

$settings = @{}
Get-Content -LiteralPath $envPath | ForEach-Object {
    if ($_ -match '^([A-Z_]+)=(.*)$') {
        $settings[$matches[1]] = $matches[2]
    }
}

if (-not $settings.ContainsKey("TEST_DATABASE_URL")) {
    throw "TEST_DATABASE_URL no está definida en .env."
}

if ([string]::IsNullOrWhiteSpace($StorageDir)) {
    $StorageDir = Join-Path $env:TEMP "acnube-e2e-storage"
}

# Este proceso usa exclusivamente la base de pruebas y un storage temporal.
$env:DATABASE_URL = $settings["TEST_DATABASE_URL"]
$env:BIND_ADDR = "127.0.0.1:$Port"
$env:ALLOWED_ORIGINS = "http://127.0.0.1:$Port"
$env:STORAGE_DIR = $StorageDir

Write-Host "Backend de pruebas en http://127.0.0.1:$Port (base acnube_test)"
Write-Host "Pulsa Ctrl+C para detenerlo."
& $executable
