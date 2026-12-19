param(
    [string]$PgHost = "127.0.0.1",
    [int]$Port = 5432,
    [string]$AdminUser = "postgres",
    [string]$PgBin = "",
    [switch]$UsePgPasswordEnv
)

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$envPath = Join-Path $projectRoot ".env"
$templatePath = Join-Path $projectRoot ".env.example"

function Find-Psql {
    if ($PgBin) {
        $candidate = Join-Path $PgBin "psql.exe"
        if (Test-Path -LiteralPath $candidate) {
            return (Resolve-Path -LiteralPath $candidate).Path
        }
        throw "No se encontró psql.exe en $PgBin"
    }

    $fromPath = Get-Command psql.exe -ErrorAction SilentlyContinue
    if ($fromPath) {
        return $fromPath.Source
    }

    $installRoot = Join-Path $env:ProgramFiles "PostgreSQL"
    if (Test-Path -LiteralPath $installRoot) {
        $versions = Get-ChildItem -LiteralPath $installRoot -Directory | Sort-Object Name -Descending
        foreach ($version in $versions) {
            $candidate = Join-Path $version.FullName "bin\psql.exe"
            if (Test-Path -LiteralPath $candidate) {
                return $candidate
            }
        }
    }

    throw "No se encontró psql.exe. Instala PostgreSQL o indica su carpeta bin con -PgBin."
}

function Invoke-Psql {
    param(
        [string]$Database,
        [string]$Sql,
        [string]$User = $AdminUser
    )

    $arguments = @(
        "-h", $PgHost,
        "-p", "$Port",
        "-U", $User,
        "-d", $Database,
        "-w",
        "-X",
        "-q",
        "-A",
        "-t",
        "-v", "ON_ERROR_STOP=1",
        "-c", $Sql
    )

    # psql escribe los errores en stderr; comprobamos el código de salida nosotros.
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $output = & $Psql @arguments 2>&1
        $exitCode = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }

    if ($exitCode -ne 0) {
        $details = ($output | ForEach-Object { $_.ToString() }) -join [Environment]::NewLine
        throw "PostgreSQL devolvió un error:`n$details"
    }
    return @($output | ForEach-Object { $_.ToString() })
}

function Invoke-PsqlScalar {
    param(
        [string]$Database,
        [string]$Sql,
        [string]$User = $AdminUser
    )
    $lines = Invoke-Psql -Database $Database -Sql $Sql -User $User
    return (($lines -join "`n").Trim())
}

$Psql = Find-Psql
Write-Host "Usando PostgreSQL en $PgHost`:$Port ($Psql)"

if ($UsePgPasswordEnv) {
    # Automatización: la contraseña llega por PGPASSWORD y no se guarda en disco.
    $adminPassword = $env:PGPASSWORD
    if ([string]::IsNullOrEmpty($adminPassword)) {
        throw "Con -UsePgPasswordEnv debes definir la variable PGPASSWORD."
    }
}
else {
    $securePassword = Read-Host -Prompt "Contraseña del usuario administrador '$AdminUser' de PostgreSQL" -AsSecureString
    $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
    try {
        $adminPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
    }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
    }

    if ([string]::IsNullOrEmpty($adminPassword)) {
        throw "La contraseña del administrador es obligatoria."
    }
}

$appRole = "acnube_app"
$databases = @("acnube", "acnube_test")
$appPassword = ([guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")).Substring(0, 48)
$previousPgPassword = $env:PGPASSWORD

try {
    $env:PGPASSWORD = $adminPassword

    $ready = Invoke-PsqlScalar -Database "postgres" -Sql "SELECT 1;"
    if ($ready -ne "1") {
        throw "No se pudo confirmar la conexión con PostgreSQL."
    }

    $roleExists = Invoke-PsqlScalar -Database "postgres" -Sql "SELECT 1 FROM pg_roles WHERE rolname = '$appRole';"
    if ($roleExists -eq "1") {
        Invoke-Psql -Database "postgres" -Sql "ALTER ROLE $appRole WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '$appPassword';" | Out-Null
        Write-Host "Rol $appRole actualizado (contraseña renovada)."
    }
    else {
        Invoke-Psql -Database "postgres" -Sql "CREATE ROLE $appRole WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '$appPassword';" | Out-Null
        Write-Host "Rol $appRole creado."
    }

    foreach ($database in $databases) {
        $exists = Invoke-PsqlScalar -Database "postgres" -Sql "SELECT 1 FROM pg_database WHERE datname = '$database';"
        if ($exists -eq "1") {
            Invoke-Psql -Database "postgres" -Sql "ALTER DATABASE $database OWNER TO $appRole;" | Out-Null
            Write-Host "Base $database comprobada."
        }
        else {
            Invoke-Psql -Database "postgres" -Sql "CREATE DATABASE $database OWNER $appRole ENCODING 'UTF8' TEMPLATE template0;" | Out-Null
            Write-Host "Base $database creada."
        }
    }

    $urlHost = $PgHost
    if ($urlHost.Contains(":") -and -not $urlHost.StartsWith("[")) {
        $urlHost = "[$urlHost]"
    }
    $databaseUrl = "postgres://${appRole}:${appPassword}@${urlHost}:${Port}/acnube"
    $testDatabaseUrl = "postgres://${appRole}:${appPassword}@${urlHost}:${Port}/acnube_test"

    if (Test-Path -LiteralPath $envPath) {
        $envText = [System.IO.File]::ReadAllText($envPath)
    }
    else {
        $envText = [System.IO.File]::ReadAllText($templatePath)
    }

    if ($envText -match "(?m)^DATABASE_URL=") {
        $envText = [regex]::Replace($envText, "(?m)^DATABASE_URL=.*$", { param($match) "DATABASE_URL=$databaseUrl" })
    }
    else {
        $envText = "DATABASE_URL=$databaseUrl`n" + $envText
    }

    if ($envText -match "(?m)^TEST_DATABASE_URL=") {
        $envText = [regex]::Replace($envText, "(?m)^TEST_DATABASE_URL=.*$", { param($match) "TEST_DATABASE_URL=$testDatabaseUrl" })
    }
    else {
        $envText = $envText.TrimEnd() + "`nTEST_DATABASE_URL=$testDatabaseUrl`n"
    }

    [System.IO.File]::WriteAllText($envPath, $envText, [System.Text.UTF8Encoding]::new($false))

    $env:PGPASSWORD = $appPassword
    $whoAmI = Invoke-PsqlScalar -Database "acnube" -Sql "SELECT current_user;" -User $appRole
    if ($whoAmI -ne $appRole) {
        throw "La comprobación de acceso con el rol de la aplicación no fue correcta."
    }
}
finally {
    if ($null -eq $previousPgPassword) {
        Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    }
    else {
        $env:PGPASSWORD = $previousPgPassword
    }
}

Write-Host ""
Write-Host "Listo. Se creó la configuración local en .env (no se guarda en Git)." -ForegroundColor Green
Write-Host "Las migraciones se aplican automáticamente al iniciar el backend."
Write-Host "Prueba la base con:  psql -h $PgHost -p $Port -U $appRole -d acnube"
