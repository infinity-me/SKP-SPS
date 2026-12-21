# ==============================================================================
# SKP School OS 2.0 — Simple Windows Operator Reconciliation Workflow (Phase 2)
# Zero database writes. Zero uploads to hosted Supabase. Sanitised output only.
#
# Run on the school Windows PC (or locally with synthetic test files):
#   .\tools\migration\reconcile-operator.ps1
#   .\tools\migration\reconcile-operator.ps1 -VidyaoneCsv "C:\SKP-Restricted\vidyaone.csv" -OutputDir "C:\SKP-Restricted\reports"
# ==============================================================================

param(
    [string]$VidyaoneCsv = "",
    [string]$NeonSnapshotJson = "",
    [string]$OutputDir = "",
    [switch]$SyntheticDemo,
    [switch]$NonInteractive
)

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host " SKP Sainik Public School - Migration Dry-Run & Reconciliation" -ForegroundColor Cyan
Write-Host " SAFE MODE: READ-ONLY (Zero DB writes, zero uploads, no Auth)" -ForegroundColor Green
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Verify Node.js is available
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "PROBLEM: Node.js was not found on this computer." -ForegroundColor Red
    Write-Host "FIX: Install Node.js LTS (v20 or v24) from https://nodejs.org, then run this script again." -ForegroundColor Yellow
    exit 1
}

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$Runner = Join-Path $RepoRoot "tools\migration\run-migration.mjs"

if (-not (Test-Path $Runner)) {
    Write-Host "PROBLEM: Could not find migration runner script at: $Runner" -ForegroundColor Red
    exit 1
}

# 2. Safe output folder (MUST be outside Git/web directories!)
if ([string]::IsNullOrWhiteSpace($OutputDir)) {
    if ($SyntheticDemo) {
        $OutputDir = Join-Path $env:TEMP "skp-synthetic-reconcile"
    } else {
        $OutputDir = "C:\SKP-Restricted\reconciliation-reports"
    }
}
$ResolvedOut = [System.IO.Path]::GetFullPath($OutputDir)
if (-not $SyntheticDemo -and $ResolvedOut -match '(\.git|frontend\\public|student-fee-app\\public)') {
    Write-Host "SAFETY STOP: Do not save school reports inside the website or Git folder." -ForegroundColor Red
    Write-Host "Please pick a private folder such as C:\SKP-Restricted\reconciliation-reports" -ForegroundColor Yellow
    exit 1
}

if (-not (Test-Path $ResolvedOut)) {
    New-Item -ItemType Directory -Path $ResolvedOut -Force | Out-Null
}
$Stamp = (Get-Date).ToString("yyyyMMdd-HHmmss")
$SummaryPath = Join-Path $ResolvedOut "sanitised-summary-$Stamp.json"

# 3. Synthetic demo mode OR real school CSV selection
if ($SyntheticDemo) {
    Write-Host "Running 50-pupil SYNTHETIC demo exercise (no real student data)..." -ForegroundColor Yellow
    node $Runner --mode=dry-run --synthetic-scale=50 --out-summary="$SummaryPath"
    $ExitCode = $LASTEXITCODE
} else {
    if ([string]::IsNullOrWhiteSpace($VidyaoneCsv) -and -not $NonInteractive) {
        Write-Host "Enter the FULL path to your VIDYAOne UTF-8 CSV file (or press Enter to cancel):"
        Write-Host "Example: C:\SKP-Restricted\vidyaone_students_2026-27.csv" -ForegroundColor DarkGray
        $VidyaoneCsv = Read-Host "VIDYAOne CSV path"
        if ([string]::IsNullOrWhiteSpace($VidyaoneCsv)) {
            Write-Host "Cancelled safely. Nothing was read or modified." -ForegroundColor Yellow
            exit 0
        }
    }

    $VidyaoneCsv = $VidyaoneCsv.Trim().Trim('"')
    if (-not (Test-Path $VidyaoneCsv)) {
        Write-Host "PROBLEM: File not found: $VidyaoneCsv" -ForegroundColor Red
        Write-Host "FIX: Check the file location and make sure it ends with .csv" -ForegroundColor Yellow
        exit 1
    }

    if ([string]::IsNullOrWhiteSpace($NeonSnapshotJson) -and -not $NonInteractive) {
        Write-Host ""
        Write-Host "Optional: Enter the FULL path to the read-only Neon JSON snapshot (press Enter to skip):"
        $NeonSnapshotJson = Read-Host "Neon JSON path"
    }

    $ArgsList = @($Runner, "--mode=dry-run", "--vidyaone-csv=$VidyaoneCsv", "--out-summary=$SummaryPath")
    if (-not [string]::IsNullOrWhiteSpace($NeonSnapshotJson)) {
        $NeonSnapshotJson = $NeonSnapshotJson.Trim().Trim('"')
        if (-not (Test-Path $NeonSnapshotJson)) {
            Write-Host "PROBLEM: Neon snapshot file not found: $NeonSnapshotJson" -ForegroundColor Red
            exit 1
        }
        $ArgsList += "--neon-json=$NeonSnapshotJson"
    }

    Write-Host ""
    Write-Host "Validating files in read-only dry-run mode..." -ForegroundColor Cyan
    & node @ArgsList
    $ExitCode = $LASTEXITCODE
}

if ($ExitCode -ne 0) {
    Write-Host ""
    Write-Host "VALIDATION STOPPED: Please review the plain-language message above." -ForegroundColor Red
    Write-Host "No student records were changed and nothing was uploaded." -ForegroundColor Green
    exit $ExitCode
}

Write-Host ""
Write-Host "==============================================================" -ForegroundColor Green
Write-Host " DRY-RUN CHECK COMPLETE (ZERO DATABASE WRITES PERFORMED)" -ForegroundColor Green
Write-Host "==============================================================" -ForegroundColor Green
Write-Host "Sanitised counts-only summary saved to:" -ForegroundColor Cyan
Write-Host "  $SummaryPath" -ForegroundColor White
Write-Host ""
Write-Host "NEXT STEPS FOR SCHOOL OFFICE:" -ForegroundColor Yellow
Write-Host "  1. Check 'balanced' is true and review CONFLICT / REJECT / DUPLICATE counts."
Write-Host "  2. Sensitive columns (Category, Religion, Aadhaar) are excluded by default."
Write-Host "  3. Legacy 'paid' fee flags NEVER generate verified receipts (count stays 0)."
Write-Host "  4. Share ONLY the sanitised counts file above — NEVER send raw student CSVs in chat."
Write-Host ""

if (-not $NonInteractive) {
    Read-Host "Press Enter to close"
}
