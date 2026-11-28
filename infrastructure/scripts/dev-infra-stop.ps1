param(
    [int]$PgPort = 5435,
    [string]$PgBin = "C:\Program Files\PostgreSQL\18\bin"
)

$DataPath = Join-Path (Resolve-Path "$PSScriptRoot\..\..\.local" -ErrorAction SilentlyContinue) "pgdata"
if ($DataPath -and (Test-Path (Join-Path $DataPath "postmaster.pid"))) {
    & "$PgBin\pg_ctl.exe" -D $DataPath stop -m fast
}
Get-Process -Name "memurai" -ErrorAction SilentlyContinue | Stop-Process -Force
Write-Output "Local PostgreSQL and Memurai stopped."
