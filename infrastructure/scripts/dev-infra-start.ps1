param(
    [int]$PgPort = 5435,
    [string]$PgBin = "C:\Program Files\PostgreSQL\18\bin",
    [string]$DataDir = "$PSScriptRoot\..\..\.local\pgdata",
    [string]$RedisExe = "C:\Users\chinn\.gemini\antigravity\brain\952aa046-605e-46df-b016-e65b500e3d4d\scratch\memurai-app\Memurai\memurai.exe"
)

$ErrorActionPreference = "Stop"
$LocalDir = Resolve-Path (New-Item -ItemType Directory -Force -Path "$PSScriptRoot\..\..\.local")
$DataPath = Join-Path $LocalDir "pgdata"
$PgLog = Join-Path $LocalDir "postgres.log"
$RedisLog = Join-Path $LocalDir "redis.log"

if (-not (Test-Path (Join-Path $DataPath "PG_VERSION"))) {
    Write-Output "Initializing PostgreSQL 18 data directory at $DataPath..."
    $pwFile = Join-Path $LocalDir "pgpass.tmp"
    [System.IO.File]::WriteAllText($pwFile, "edusphere_dev_pass")
    & "$PgBin\initdb.exe" -D $DataPath -U postgres --pwfile="$pwFile" -A scram-sha-256 -E UTF8 --no-locale
    Remove-Item $pwFile -Force
}

$pgRunning = & "$PgBin\pg_isready.exe" -h 127.0.0.1 -p $PgPort 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Output "Starting PostgreSQL 18 on port $PgPort..."
    & "$PgBin\pg_ctl.exe" -D $DataPath -l $PgLog -o "-p $PgPort -h 127.0.0.1" start
}

$env:PGPASSWORD = "edusphere_dev_pass"
$dbExists = & "$PgBin\psql.exe" -h 127.0.0.1 -p $PgPort -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='edusphere'"
if ($dbExists -ne "1") {
    & "$PgBin\createdb.exe" -h 127.0.0.1 -p $PgPort -U postgres edusphere
}
$testDbExists = & "$PgBin\psql.exe" -h 127.0.0.1 -p $PgPort -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='edusphere_test'"
if ($testDbExists -ne "1") {
    & "$PgBin\createdb.exe" -h 127.0.0.1 -p $PgPort -U postgres edusphere_test
}

if (Test-Path $RedisExe) {
    $redisPortOpen = (Test-NetConnection -ComputerName 127.0.0.1 -Port 6379 -WarningAction SilentlyContinue).TcpTestSucceeded
    if (-not $redisPortOpen) {
        Write-Output "Starting Redis-compatible Memurai on port 6379..."
        Start-Process -FilePath $RedisExe -ArgumentList "--port 6379 --bind 127.0.0.1" -RedirectStandardOutput $RedisLog -WindowStyle Hidden
        Start-Sleep -Seconds 1
    }
}

Write-Output "PostgreSQL (127.0.0.1:$PgPort) and Redis (127.0.0.1:6379) ready."
