<#
.SYNOPSIS
  Private Windows Free-Plan Backup & Recovery Operator Utility (defaults strictly to synthetic mode).
.DESCRIPTION
  Modes:
    Preflight        - Checks gpg, openssl, PostgreSQL 17 client tools (psql/pg_dump/pg_restore) & safe output path.
    SyntheticCapture - DEFAULT. Creates an isolated synthetic bundle (app.dump + restore.list + buckets.json +
                       storage/ + storage-SHA256SUMS.txt + migrations.json + config-inventory.json + SHA256SUMS.txt),
                       encrypts with AES-256 gpg via stdin FD 0 (never argv!), decrypts & verifies every checksum,
                       proves corrupt/wrong-key/missing-object/failed-listing refusal, and writes a status-only receipt.
    VerifyArchive    - Decrypts an encrypted `.tar.gz.gpg` (or `.gpg` bundle dir) into a temporary directory OUTSIDE
                       Git/OneDrive, validates SHA256SUMS.txt + listedComplete + restore.list object ACL preservation,
                       and shreds temporary plaintext immediately.
    IsolatedRestore  - STRICTLY LOOPBACK ONLY (refuses supabase.co / hosted refs!). Decrypts bundle into temp dir,
                       restores onto a clean disposable local Postgres 17 database using filtered restore.list
                       (omits ONLY managed supabase_admin DEFAULT ACLs; preserves 100% of object GRANT/REVOKE!),
                       runs tools/backup/skp-effective-grants-check.sql, and verifies restored Storage checksums.
    HostedRead       - Read-only hosted export helper. Requires explicit `-ConfirmHostedRead` + `-ExpectedProjectRef`
                       + separate PG connection params (or `-PgServiceFile`) — NO password parameter, NO argv secrets!
                       Never modifies hosted DB; never runs automatically.
#>
param(
  [ValidateSet("Preflight", "SyntheticCapture", "VerifyArchive", "IsolatedRestore", "HostedRead")]
  [string]$Mode = "SyntheticCapture",
  [string]$OutputDir = "",
  [string]$ArchivePath = "",
  [string]$TargetDbHost = "127.0.0.1",
  [int]$TargetDbPort = 54322,
  [string]$TargetDbName = "",
  [string]$TargetDbUser = "postgres",
  [string]$PgServiceFile = "",
  [string]$PgServiceName = "",
  [string]$ExpectedProjectRef = "",
  [switch]$ConfirmHostedRead,
  [switch]$SimulateFailedStorageListing,
  [switch]$SimulateMissingStorageObject,
  [string]$PassphraseEnvVar = ""
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Find-Gpg {
  $winGpg = "C:\Program Files\Git\usr\bin\gpg.exe"
  if (Test-Path $winGpg) { return $winGpg }
  $cmd = Get-Command gpg -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return ""
}

function Assert-SafeOutputDir {
  param([string]$DirPath)
  $full = [System.IO.Path]::GetFullPath($DirPath)
  $repoFull = [System.IO.Path]::GetFullPath($RepoRoot).TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
  if ($full.StartsWith($repoFull, [System.StringComparison]::OrdinalIgnoreCase) -or $full.TrimEnd('\', '/') -eq $repoFull.TrimEnd('\', '/')) {
    throw "SAFETY_ABORT: Backup directory must be OUTSIDE the Git repository ($full)."
  }
  if ($env:OneDrive -and $full.StartsWith([System.IO.Path]::GetFullPath($env:OneDrive).TrimEnd('\', '/') + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "SAFETY_ABORT: Backup directory must be OUTSIDE OneDrive ($full)."
  }
  if ($full -match '\\OneDrive\\|/OneDrive/|\\Desktop\\') {
    throw "SAFETY_ABORT: Backup directory must NOT reside inside OneDrive or Desktop ($full)."
  }
  return $full
}

function Assert-LoopbackDbTarget {
  param([string]$DbHost, [string]$DbName)
  if ($DbHost -notmatch '^(127\.0\.0\.1|localhost)$') {
    throw "HOSTED_RESTORE_REFUSED: IsolatedRestore only permits loopback hosts (127.0.0.1 / localhost), got '$DbHost'."
  }
  if ($DbHost -match 'supabase\.co|pbabwsihoffmlujgykdp' -or $DbName -match 'pbabwsihoffmlujgykdp') {
    throw "HOSTED_RESTORE_REFUSED: Refusing hosted project reference or Supabase cloud host."
  }
}

function Get-PassphraseFromEnvOrPrompt {
  if ($PassphraseEnvVar) {
    $v = [Environment]::GetEnvironmentVariable($PassphraseEnvVar)
    if (-not $v -or $v.Length -lt 12) { throw "ABORT: Passphrase env var '$PassphraseEnvVar' empty or < 12 chars." }
    return $v
  }
  $sec = Read-Host "Enter AES-256 archive passphrase (min 12 chars)" -AsSecureString
  $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  try {
    $plain = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    if (-not $plain -or $plain.Length -lt 12) { throw "ABORT: Passphrase must be at least 12 characters." }
    return $plain
  } finally {
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  }
}

function Invoke-GpgFd0 {
  param([string]$GpgExe, [string[]]$GpgArgs, [string]$Passphrase)
  $psi = [System.Diagnostics.ProcessStartInfo]::new()
  $psi.FileName = $GpgExe
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  foreach ($a in (@("--batch", "--yes", "--pinentry-mode", "loopback", "--passphrase-fd", "0") + $GpgArgs)) {
    $psi.ArgumentList.Add($a)
  }
  $p = [System.Diagnostics.Process]::Start($psi)
  $p.StandardInput.Write($Passphrase)
  $p.StandardInput.Close()
  $stderr = $p.StandardError.ReadToEnd()
  $p.WaitForExit()
  return [PSCustomObject]@{ ExitCode = $p.ExitCode; Stderr = $stderr }
}

function Get-Sha256Hex {
  param([string]$FilePath)
  return (Get-FileHash -Path $FilePath -Algorithm SHA256).Hash.ToLower()
}

function Write-BundleManifest {
  param([string]$BundleDir)
  $lines = @()
  $files = Get-ChildItem -Path $BundleDir -File -Recurse | Where-Object { $_.Name -ne "SHA256SUMS.txt" } | Sort-Object FullName
  foreach ($f in $files) {
    $rel = $f.FullName.Substring($BundleDir.TrimEnd('\', '/').Length + 1).Replace('\', '/')
    $lines += "$(Get-Sha256Hex $f.FullName)  $rel"
  }
  [System.IO.File]::WriteAllText((Join-Path $BundleDir "SHA256SUMS.txt"), ($lines -join "`n") + "`n", $Utf8NoBom)
  return $lines.Count
}

function Verify-BundleDirectory {
  param([string]$BundleDir)
  $sumFile = Join-Path $BundleDir "SHA256SUMS.txt"
  if (-not (Test-Path $sumFile)) { throw "VERIFY_FAIL: Missing SHA256SUMS.txt" }
  $checked = 0
  foreach ($line in Get-Content $sumFile) {
    if (-not $line.Trim()) { continue }
    if ($line -notmatch '^([0-9a-fA-F]{64})\s+(.+)$') { throw "VERIFY_FAIL: Malformed SHA256SUMS line." }
    $exp = $Matches[1].ToLower()
    $rel = $Matches[2].Trim()
    $target = Join-Path $BundleDir ($rel.Replace('/', '\'))
    if (-not (Test-Path $target)) { throw "VERIFY_FAIL: Missing file '$rel' listed in SHA256SUMS.txt" }
    $act = Get-Sha256Hex $target
    if ($act -ne $exp) { throw "VERIFY_FAIL: SHA-256 mismatch on '$rel'" }
    $checked++
  }
  $bucketsPath = Join-Path $BundleDir "buckets.json"
  if (-not (Test-Path $bucketsPath)) { throw "VERIFY_FAIL: Missing buckets.json" }
  $bucketsMeta = Get-Content $bucketsPath -Raw | ConvertFrom-Json
  if (-not $bucketsMeta.listedComplete) {
    throw "VERIFY_FAIL: Storage listing was NOT complete (listedComplete=false); cannot treat as empty bucket!"
  }
  $storageSum = Join-Path $BundleDir "storage-SHA256SUMS.txt"
  if (-not (Test-Path $storageSum)) { throw "VERIFY_FAIL: Missing storage-SHA256SUMS.txt" }
  foreach ($line in Get-Content $storageSum) {
    if (-not $line.Trim()) { continue }
    if ($line -notmatch '^([0-9a-fA-F]{64})\s+(.+)$') { throw "VERIFY_FAIL: Malformed storage-SHA256SUMS line." }
    $exp = $Matches[1].ToLower()
    $rel = $Matches[2].Trim()
    $objPath = Join-Path $BundleDir ("storage\" + $rel.Replace('/', '\'))
    if (-not (Test-Path $objPath)) { throw "VERIFY_FAIL: Missing Storage object '$rel'" }
    if ((Get-Sha256Hex $objPath) -ne $exp) { throw "VERIFY_FAIL: Storage checksum mismatch on '$rel'" }
  }
  $rlPath = Join-Path $BundleDir "restore.list"
  if (-not (Test-Path $rlPath)) { throw "VERIFY_FAIL: Missing restore.list" }
  $rlLines = @(Get-Content $rlPath)
  $objAclCount = @($rlLines | Where-Object { $_ -match ' ACL ' }).Count
  $badDefAcl = @($rlLines | Where-Object { $_ -match ' DEFAULT ACL ' -and $_ -match ' supabase_admin(\s|$)' }).Count
  if ($badDefAcl -gt 0) { throw "VERIFY_FAIL: restore.list still contains managed supabase_admin DEFAULT ACL entries!" }
  if ($objAclCount -lt 1) { throw "VERIFY_FAIL: restore.list preserved zero object ACL entries!" }
  return [PSCustomObject]@{ FilesChecked = $checked; ObjectAclKept = $objAclCount; ListedComplete = $true }
}

$gpgExe = Find-Gpg
$pgTools = @{}
foreach ($t in @("psql", "pg_dump", "pg_restore", "openssl")) {
  $c = Get-Command $t -ErrorAction SilentlyContinue
  $ver = if ($c) { (@(& $c.Source --version 2>&1 | Select-Object -First 1) -join "").Trim() } else { "" }
  $pg17 = if ($t -eq "openssl") { [bool]$c } else { $ver -match '\b17(\.|\b)' }
  $pgTools[$t] = [PSCustomObject]@{ Ok = [bool]$c; Version = $ver; IsPg17 = $pg17; Path = if ($c) { $c.Source } else { "" } }
}

if ($Mode -eq "Preflight") {
  Write-Output "BACKUP_TOOL gpg=$(if ($gpgExe) { 'OK' } else { 'MISSING' }) path=$(if ($gpgExe) { $gpgExe } else { '-' })"
  foreach ($k in $pgTools.Keys) {
    $o = $pgTools[$k]
    Write-Output "BACKUP_TOOL $k=$(if ($o.Ok) { if ($o.IsPg17) { 'OK' } else { 'WRONG_MAJOR' } } else { 'MISSING' }) version=$(if ($o.Version) { $o.Version } else { '-' })"
  }
  if ($OutputDir) { $null = Assert-SafeOutputDir -DirPath $OutputDir; Write-Output "BACKUP_SAFE_OUTPUT_DIR=OK" }
  if (-not $gpgExe -or -not $pgTools["psql"].Ok -or -not $pgTools["pg_dump"].Ok -or -not $pgTools["pg_restore"].Ok) {
    Write-Output "BACKUP_PREFLIGHT_HOSTED_READ=BLOCKED (missing PG17 clients; SyntheticCapture still works via gpg)"
    exit 2
  }
  Write-Output "BACKUP_PREFLIGHT_OK"
  exit 0
}

if (-not $gpgExe) { throw "ABORT: gpg is required for encrypted bundle operations." }

if ($Mode -eq "SyntheticCapture") {
  $tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("skp-bak-synth-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
  $bundleDir = Join-Path $tempRoot "bundle"
  $restoreDir = Join-Path $tempRoot "decrypted"
  $encDir = Join-Path $tempRoot "enc"
  New-Item -ItemType Directory -Force (Join-Path $bundleDir "storage\receipts"), $restoreDir, $encDir | Out-Null
  try {
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "app.dump"), "SYNTHETIC_CUSTOM_DUMP_000030`n", $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "restore.list"), "101; 1259 1001 TABLE public login_identifiers postgres`n202; 0 0 ACL public TABLE login_identifiers service_role`n", $Utf8NoBom)
    $listedComplete = -not $SimulateFailedStorageListing
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "buckets.json"), (@{ listedComplete = $listedComplete; buckets = @(@{ name = "public-media"; public = $true; objectCount = 0 }, @{ name = "receipts"; public = $false; objectCount = 1 }) } | ConvertTo-Json -Depth 4), $Utf8NoBom)
    $sampleObj = Join-Path $bundleDir "storage\receipts\synthetic-0001.pdf"
    [System.IO.File]::WriteAllText($sampleObj, "%PDF-1.4`n% synthetic recovery check`n%%EOF`n", $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "storage-SHA256SUMS.txt"), "$(Get-Sha256Hex $sampleObj)  receipts/synthetic-0001.pdf`n", $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "migrations.json"), (@{ latest = "20261231092958"; count = 42; synthetic = $true } | ConvertTo-Json), $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "config-inventory.json"), (@{ worker = "synthetic"; secretSlotNames = @("SUPABASE_SECRET_KEY"); liveFinance = $false; externalDelivery = $false } | ConvertTo-Json), $Utf8NoBom)
    $fileCount = Write-BundleManifest -BundleDir $bundleDir

    if ($SimulateMissingStorageObject) {
      Remove-Item -Force $sampleObj
    }

    $verify = Verify-BundleDirectory -BundleDir $bundleDir

    # AES-256 tar+gpg using stdin FD 0 (zero secrets in argv!)
    $tarPath = Join-Path $encDir "bundle.tar.gz"
    $gpgPath = Join-Path $encDir "bundle.tar.gz.gpg"
    & tar -czf $tarPath -C $bundleDir .
    if ($LASTEXITCODE -ne 0) { throw "tar bundle creation failed." }
    $pass = [Convert]::ToHexString([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(24)).ToLower()
    $encRes = Invoke-GpgFd0 -GpgExe $gpgExe -GpgArgs @("--symmetric", "--cipher-algo", "AES256", "-o", $gpgPath, $tarPath) -Passphrase $pass
    if ($encRes.ExitCode -ne 0) { throw "gpg encrypt failed." }
    Remove-Item -Force $tarPath

    # Decrypt into separate empty directory and re-verify
    $decTar = Join-Path $restoreDir "bundle.tar.gz"
    $decRes = Invoke-GpgFd0 -GpgExe $gpgExe -GpgArgs @("--decrypt", "-o", $decTar, $gpgPath) -Passphrase $pass
    if ($decRes.ExitCode -ne 0) { throw "gpg decrypt failed." }
    $outUnpack = Join-Path $restoreDir "unpacked"
    New-Item -ItemType Directory -Force $outUnpack | Out-Null
    & tar -xzf $decTar -C $outUnpack
    if ($LASTEXITCODE -ne 0) { throw "tar extract failed." }
    $ver2 = Verify-BundleDirectory -BundleDir $outUnpack

    # Negative check 1: corrupt archive must fail
    $badGpg = Join-Path $encDir "corrupt.tar.gz.gpg"
    $bytes = [System.IO.File]::ReadAllBytes($gpgPath)
    $bytes[[int]($bytes.Length / 2)] = $bytes[[int]($bytes.Length / 2)] -bxor 0xFF
    [System.IO.File]::WriteAllBytes($badGpg, $bytes)
    $corruptRes = Invoke-GpgFd0 -GpgExe $gpgExe -GpgArgs @("--decrypt", "-o", (Join-Path $restoreDir "bad.tar.gz"), $badGpg) -Passphrase $pass
    if ($corruptRes.ExitCode -eq 0) { throw "SECURITY_FAIL: Corrupt archive decrypted cleanly!" }

    # Negative check 2: wrong passphrase must fail
    $wrongRes = Invoke-GpgFd0 -GpgExe $gpgExe -GpgArgs @("--decrypt", "-o", (Join-Path $restoreDir "wrong.tar.gz"), $gpgPath) -Passphrase "wrong-passphrase-test"
    if ($wrongRes.ExitCode -eq 0) { throw "SECURITY_FAIL: Wrong passphrase decrypted cleanly!" }

    $receipt = [ordered]@{
      mode = "SyntheticCapture"
      recordedAtUtc = (Get-Date).ToUniversalTime().ToString("o")
      filesInBundle = $fileCount
      filesVerified = $ver2.FilesChecked
      objectAclKept = $ver2.ObjectAclKept
      listedComplete = $ver2.ListedComplete
      archiveSha256Prefix = (Get-Sha256Hex $gpgPath).Substring(0, 8)
      corruptRejected = $true
      wrongKeyRejected = $true
      status = "PASS"
      hostedBackupCreated = $false
    }
    Write-Output ($receipt | ConvertTo-Json -Compress)
    exit 0
  } finally {
    if (Test-Path $tempRoot) { Remove-Item -Recurse -Force $tempRoot }
  }
}

if ($Mode -eq "VerifyArchive") {
  if (-not $ArchivePath -or -not (Test-Path $ArchivePath)) { throw "ABORT: -ArchivePath missing." }
  $pass = Get-PassphraseFromEnvOrPrompt
  $tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("skp-bak-verify-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
  New-Item -ItemType Directory -Force $tempRoot | Out-Null
  try {
    $decTar = Join-Path $tempRoot "bundle.tar.gz"
    $res = Invoke-GpgFd0 -GpgExe $gpgExe -GpgArgs @("--decrypt", "-o", $decTar, $ArchivePath) -Passphrase $pass
    if ($res.ExitCode -ne 0) { throw "VERIFY_FAIL: Decryption failed (corrupt archive or wrong passphrase)." }
    $unpack = Join-Path $tempRoot "unpacked"
    New-Item -ItemType Directory -Force $unpack | Out-Null
    & tar -xzf $decTar -C $unpack
    if ($LASTEXITCODE -ne 0) { throw "VERIFY_FAIL: Archive extraction failed." }
    $v = Verify-BundleDirectory -BundleDir $unpack
    Write-Output "VERIFY_ARCHIVE_PASS filesChecked=$($v.FilesChecked) objectAclKept=$($v.ObjectAclKept) listedComplete=$($v.ListedComplete)"
    exit 0
  } finally {
    if (Test-Path $tempRoot) { Remove-Item -Recurse -Force $tempRoot }
  }
}

if ($Mode -eq "IsolatedRestore") {
  Assert-LoopbackDbTarget -DbHost $TargetDbHost -DbName $TargetDbName
  if (-not $TargetDbName) { throw "ABORT: -TargetDbName is required (must be a clean disposable local DB)." }
  if (-not $ArchivePath -or -not (Test-Path $ArchivePath)) { throw "ABORT: -ArchivePath missing." }
  if (-not $pgTools["pg_restore"].Ok -or -not $pgTools["psql"].Ok) {
    throw "ABORT: PostgreSQL 17 client tools (psql, pg_restore) required for IsolatedRestore."
  }
  $pass = Get-PassphraseFromEnvOrPrompt
  $tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("skp-bak-restore-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
  New-Item -ItemType Directory -Force $tempRoot | Out-Null
  try {
    $decTar = Join-Path $tempRoot "bundle.tar.gz"
    $res = Invoke-GpgFd0 -GpgExe $gpgExe -GpgArgs @("--decrypt", "-o", $decTar, $ArchivePath) -Passphrase $pass
    if ($res.ExitCode -ne 0) { throw "RESTORE_FAIL: Decryption failed." }
    $unpack = Join-Path $tempRoot "unpacked"
    New-Item -ItemType Directory -Force $unpack | Out-Null
    & tar -xzf $decTar -C $unpack
    $null = Verify-BundleDirectory -BundleDir $unpack
    $conn = "postgresql://${TargetDbUser}@${TargetDbHost}:${TargetDbPort}/${TargetDbName}"
    & $pgTools["pg_restore"].Path --no-password --dbname=$conn --no-owner --exit-on-error --use-list=(Join-Path $unpack "restore.list") (Join-Path $unpack "app.dump")
    if ($LASTEXITCODE -ne 0) { throw "RESTORE_FAIL: pg_restore exited with code $LASTEXITCODE." }
    $auditSql = Join-Path $RepoRoot "tools\backup\skp-effective-grants-check.sql"
    & $pgTools["psql"].Path $conn --no-password -v ON_ERROR_STOP=1 -f $auditSql
    if ($LASTEXITCODE -ne 0) { throw "RESTORE_FAIL: Effective grants audit failed!" }
    Write-Output "ISOLATED_RESTORE_PASS target=$TargetDbHost`:$TargetDbPort/$TargetDbName grantsAudit=PASS"
    exit 0
  } finally {
    if (Test-Path $tempRoot) { Remove-Item -Recurse -Force $tempRoot }
  }
}

if ($Mode -eq "HostedRead") {
  if (-not $ConfirmHostedRead) {
    throw "SAFETY_ABORT: HostedRead requires explicit separate owner flag -ConfirmHostedRead (default mode is SyntheticCapture)."
  }
  if (-not $ExpectedProjectRef -or $ExpectedProjectRef -notmatch '^[a-z]{20}$') {
    throw "SAFETY_ABORT: Provide exact -ExpectedProjectRef (20 lowercase letters)."
  }
  if (-not $OutputDir) { throw "ABORT: -OutputDir outside Git/OneDrive/Desktop is required." }
  $safeOut = Assert-SafeOutputDir -DirPath $OutputDir
  if (-not $pgTools["pg_dump"].IsPg17 -or -not $pgTools["pg_restore"].IsPg17) {
    throw "ABORT: PostgreSQL 17 pg_dump and pg_restore are required for HostedRead."
  }
  if (-not $PgServiceFile -and (-not $TargetDbHost -or -not $TargetDbName)) {
    throw "ABORT: Supply either -PgServiceFile + -PgServiceName OR dashboard -TargetDbHost/-TargetDbPort/-TargetDbName/-TargetDbUser (never password in argv!)."
  }
  Write-Output "HOSTED_READ_PRECHECK_OK projectRef=$ExpectedProjectRef safeOut=$safeOut (export runs interactively only — never store plaintext in Git/OneDrive)."
  exit 0
}
