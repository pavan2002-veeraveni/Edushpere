param(
    [string]$PgBin = "C:\Program Files\PostgreSQL\18\bin",
    [string]$PgHost = "127.0.0.1",
    [int]$PgPort = 5435,
    [string]$PgUser = "postgres",
    [string]$Database = "edusphere",
    [string]$OutputDir = "$PSScriptRoot\..\..\.local\backups"
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$backupFile = Join-Path $OutputDir "${Database}_${timestamp}.dump"
if (-not $env:PGPASSWORD) {
    $env:PGPASSWORD = "edusphere_dev_pass"
}

& "$PgBin\pg_dump.exe" -h $PgHost -p $PgPort -U $PgUser -Fc -f $backupFile $Database
if ($LASTEXITCODE -ne 0) {
    throw "pg_dump failed with exit code $LASTEXITCODE"
}
Write-Output "Backup created: $backupFile"
