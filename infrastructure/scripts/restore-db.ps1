param(
    [Parameter(Mandatory=$true)][string]$BackupFile,
    [string]$PgBin = "C:\Program Files\PostgreSQL\18\bin",
    [string]$PgHost = "127.0.0.1",
    [int]$PgPort = 5435,
    [string]$PgUser = "postgres",
    [string]$TargetDatabase = "edusphere_restore_verify"
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $BackupFile)) {
    throw "Backup file not found: $BackupFile"
}
if (-not $env:PGPASSWORD) {
    $env:PGPASSWORD = "edusphere_dev_pass"
}

& "$PgBin\psql.exe" -h $PgHost -p $PgPort -U $PgUser -d postgres -c "DROP DATABASE IF EXISTS `"$TargetDatabase`";"
& "$PgBin\createdb.exe" -h $PgHost -p $PgPort -U $PgUser $TargetDatabase
& "$PgBin\pg_restore.exe" -h $PgHost -p $PgPort -U $PgUser -d $TargetDatabase --no-owner --no-privileges $BackupFile
if ($LASTEXITCODE -ne 0) {
    throw "pg_restore failed with exit code $LASTEXITCODE"
}
Write-Output "Restore completed into database: $TargetDatabase"
