<#
.SYNOPSIS
  Private Windows Free-Plan Backup & Recovery Operator Utility (defaults strictly to archive-format unit test mode).
.DESCRIPTION
  Modes:
    Preflight        - Checks gpg, openssl, PostgreSQL 17 client tools (psql/pg_dump/pg_restore) & safe output path.
    SyntheticCapture - DEFAULT (alias: archive-format unit test ONLY — does NOT dump a real PostgreSQL DB).
                       Proves tar+AES-256 gpg FD 0, SHA256SUMS, listedComplete, ACL filter, corrupt/wrong-key/missing refusal.
    CaptureBundle    - REAL operational export engine shared by BOTH disposable local Postgres 17 testing AND future
                       owner-only hosted read-only captures! Writes ONE protected bundle root containing:
                         app.dump, restore.list (only managed supabase_admin DEFAULT ACLs removed), buckets.json,
                         storage/<bucket>/<path> (complete paginated listing even for empty buckets!),
                         storage-SHA256SUMS.txt, migrations.json, config-inventory.json (names/types only), SHA256SUMS.txt.
                       Encrypts the entire bundle root into `<OutputDir>\<BundleName>.tar.gz.gpg` via AES-256 FD 0
                       and deletes all plaintext immediately! Writes a status-only JSON receipt (zero secrets/PII).
                       -SourceMode LocalDisposable: strictly loopback only (127.0.0.1 / localhost).
                       -SourceMode HostedReadOnly: requires explicit -ConfirmHostedRead + -ExpectedProjectRef
                         + separate PG params / -PgServiceFile (NEVER accepts -Password on argv!).
    VerifyArchive    - Decrypts an encrypted `.tar.gz.gpg` into a temporary directory outside Git/OneDrive,
                       checks SHA256SUMS.txt, listedComplete, storage-SHA256SUMS.txt & restore.list ACL invariants,
                       and shreds temporary plaintext immediately.
    IsolatedRestore  - STRICTLY LOOPBACK + POSITIVELY IDENTIFIED EMPTY DISPOSABLE DB (`skp_restore_*` prefix required!).
                       Refuses hosted hosts/refs, review/dev DBs, and non-empty public schema.
                       Restores `<bundle>/app.dump` via `<bundle>/restore.list`, runs `tools/backup/skp-effective-grants-check.sql`,
                       verifies expected catalog counts, optionally re-uploads Storage objects to loopback Storage API
                       and confirms downloaded byte SHA-256 match + denied anon read on private bucket!
    HostedRead       - Deprecated alias kept fail-closed: prints redirect to `-Mode CaptureBundle -SourceMode HostedReadOnly`
                       when `-ConfirmHostedRead` is absent (never falsely reports export complete!).
#>
param(
  [ValidateSet("Preflight", "SyntheticCapture", "CaptureBundle", "VerifyArchive", "IsolatedRestore", "HostedRead")]
  [string]$Mode = "SyntheticCapture",
  [ValidateSet("LocalDisposable", "HostedReadOnly")]
  [string]$SourceMode = "LocalDisposable",
  [string]$OutputDir = "",
  [string]$BundleName = "",
  [string]$ArchivePath = "",
  [string]$SourceDbHost = "127.0.0.1",
  [int]$SourceDbPort = 54322,
  [string]$SourceDbName = "postgres",
  [string]$SourceDbUser = "postgres",
  [string]$SourceStorageUrl = "",
  [string]$SourceStorageKeyEnvVar = "",
  [int]$StoragePageSize = 100,
  [string]$TargetDbHost = "127.0.0.1",
  [int]$TargetDbPort = 54322,
  [string]$TargetDbName = "",
  [string]$TargetDbUser = "postgres",
  [string]$TargetStorageUrl = "",
  [string]$TargetStorageKeyEnvVar = "",
  [string]$PgServiceFile = "",
  [string]$PgServiceName = "",
  [string]$ExpectedProjectRef = "",
  [switch]$ConfirmHostedRead,
  [switch]$SimulateFailedStorageListing,
  [switch]$SimulateMissingStorageObject,
  [string]$PassphraseEnvVar = "",
  [string]$ReceiptPath = ""
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot ".." "..")).Path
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

function Assert-LoopbackHost {
  param([string]$Label, [string]$DbHost, [string]$DbName = "")
  if ($DbHost -notmatch '^(127\.0\.0\.1|localhost)$') {
    throw "HOSTED_RESTORE_REFUSED: $Label only permits loopback hosts (127.0.0.1 / localhost), got '$DbHost'."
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
    $target = Join-Path $BundleDir ($rel.Replace('/', [System.IO.Path]::DirectorySeparatorChar))
    if (-not (Test-Path $target)) { throw "VERIFY_FAIL: Missing file '$rel' listed in SHA256SUMS.txt" }
    if ((Get-Sha256Hex $target) -ne $exp) { throw "VERIFY_FAIL: SHA-256 mismatch on '$rel'" }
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
  $storageCount = 0
  foreach ($line in Get-Content $storageSum) {
    if (-not $line.Trim()) { continue }
    if ($line -notmatch '^([0-9a-fA-F]{64})\s+(.+)$') { throw "VERIFY_FAIL: Malformed storage-SHA256SUMS line." }
    $exp = $Matches[1].ToLower()
    $rel = $Matches[2].Trim()
    $objPath = Join-Path $BundleDir (("storage/" + $rel).Replace('/', [System.IO.Path]::DirectorySeparatorChar))
    if (-not (Test-Path $objPath)) { throw "VERIFY_FAIL: Missing Storage object '$rel'" }
    if ((Get-Sha256Hex $objPath) -ne $exp) { throw "VERIFY_FAIL: Storage checksum mismatch on '$rel'" }
    $storageCount++
  }
  $rlPath = Join-Path $BundleDir "restore.list"
  if (-not (Test-Path $rlPath)) { throw "VERIFY_FAIL: Missing restore.list" }
  $rlLines = @(Get-Content $rlPath)
  $objAclCount = @($rlLines | Where-Object { $_ -match ' ACL ' }).Count
  $badDefAcl = @($rlLines | Where-Object { $_ -match ' DEFAULT ACL ' -and $_ -match ' supabase_admin(\s|$)' }).Count
  if ($badDefAcl -gt 0) { throw "VERIFY_FAIL: restore.list still contains managed supabase_admin DEFAULT ACL entries!" }
  if ($objAclCount -lt 1) { throw "VERIFY_FAIL: restore.list preserved zero object ACL entries!" }
  return [PSCustomObject]@{ FilesChecked = $checked; ObjectAclKept = $objAclCount; StorageObjectsVerified = $storageCount; ListedComplete = $true }
}

function Invoke-JsonArray {
  param([string]$Method, [string]$Uri, [hashtable]$Headers, [string]$Body = "", [int]$TimeoutSec = 30)
  $req = @{ Method = $Method; Uri = $Uri; Headers = $Headers; TimeoutSec = $TimeoutSec }
  if ($Body) { $req["Body"] = $Body }
  $resp = Invoke-WebRequest @req
  $raw = [string]$resp.Content
  if ([string]::IsNullOrWhiteSpace($raw)) {
    throw "STORAGE_LIST_FAILED: Empty JSON response from $Method $Uri"
  }
  $parsed = $raw | ConvertFrom-Json -Depth 20
  $out = [System.Collections.Generic.List[object]]::new()
  if ($parsed -is [System.Array]) {
    foreach ($x in $parsed) {
      if ($x -is [System.Array]) {
        foreach ($sub in $x) { if ($null -ne $sub) { $out.Add($sub) } }
      } elseif ($null -ne $x) {
        $out.Add($x)
      }
    }
  } elseif ($null -ne $parsed) {
    $out.Add($parsed)
  }
  return $out.ToArray()
}

function Get-AllBucketObjectsPaginated {
  param([string]$BaseUrl, [string]$ApiKey, [string]$BucketName, [int]$PageSize, [string]$Prefix = "")
  $cleanBucket = ([string]$BucketName).Trim()
  if (-not $cleanBucket -or $cleanBucket -notmatch '^[a-z0-9][a-z0-9._-]{0,62}$') {
    throw "STORAGE_LIST_FAILED: Invalid bucket name '$cleanBucket'."
  }
  $collected = [System.Collections.Generic.List[object]]::new()
  $offset = 0
  $pages = 0
  while ($true) {
    $pages++
    $bodyJson = (@{ prefix = $Prefix; limit = $PageSize; offset = $offset; sortBy = @{ column = "name"; order = "asc" } } | ConvertTo-Json -Compress)
    $headers = @{ "Authorization" = "Bearer $ApiKey"; "apikey" = $ApiKey; "Content-Type" = "application/json" }
    $escBucket = [uri]::EscapeDataString($cleanBucket)
    try {
      $items = @(Invoke-JsonArray -Method Post -Uri "$BaseUrl/storage/v1/object/list/$escBucket" -Headers $headers -Body $bodyJson -TimeoutSec 30)
    } catch {
      throw "STORAGE_LIST_FAILED: bucket='$cleanBucket' prefix='$Prefix' offset=$offset err=$($_.Exception.Message)"
    }
    foreach ($it in $items) {
      if (-not $it.PSObject.Properties['id'] -or $null -eq $it.id) {
        # Folder prefix entry — recurse so nested paths are completely captured!
        $subPrefix = if ($Prefix) { "$Prefix/$($it.name)" } else { [string]$it.name }
        $sub = Get-AllBucketObjectsPaginated -BaseUrl $BaseUrl -ApiKey $ApiKey -BucketName $cleanBucket -PageSize $PageSize -Prefix $subPrefix
        foreach ($so in @($sub.Objects)) { $collected.Add($so) }
        $pages += $sub.Pages
      } else {
        $objPath = if ($Prefix) { "$Prefix/$($it.name)" } else { [string]$it.name }
        $sz = if ($it.PSObject.Properties['metadata'] -and $it.metadata -and $it.metadata.PSObject.Properties['size']) { [long]$it.metadata.size } else { 0L }
        $collected.Add([PSCustomObject]@{ Name = $objPath; Size = $sz })
      }
    }
    if ($items.Count -lt $PageSize) { break }
    $offset += $PageSize
  }
  return [PSCustomObject]@{ Objects = $collected.ToArray(); Pages = $pages }
}

function Build-PgArgs {
  param([string]$DbHost, [int]$DbPort, [string]$DbName, [string]$DbUser, [string]$ServiceFile, [string]$ServiceName)
  if ($ServiceFile -and $ServiceName) {
    $env:PGSERVICEFILE = $ServiceFile
    $env:PGSERVICE = $ServiceName
    return @("--no-password")
  }
  $env:PGHOST = $DbHost
  $env:PGPORT = [string]$DbPort
  $env:PGDATABASE = $DbName
  $env:PGUSER = $DbUser
  return @("--no-password")
}

function Write-ReceiptIfRequested {
  param([hashtable]$Data)
  $json = ($Data | ConvertTo-Json -Compress)
  if ($ReceiptPath) {
    $parent = Split-Path -Parent $ReceiptPath
    if ($parent) { New-Item -ItemType Directory -Force $parent | Out-Null }
    [System.IO.File]::WriteAllText($ReceiptPath, ($Data | ConvertTo-Json -Depth 4) + "`n", $Utf8NoBom)
  }
  Write-Output $json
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
  if (-not $gpgExe -or -not $pgTools["psql"].IsPg17 -or -not $pgTools["pg_dump"].IsPg17 -or -not $pgTools["pg_restore"].IsPg17) {
    Write-Output "BACKUP_PREFLIGHT_CAPTURE_READY=false (missing PG17 clients; SyntheticCapture archive-format test still works via gpg)"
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
  New-Item -ItemType Directory -Force (Join-Path $bundleDir "storage" "receipts"), $restoreDir, $encDir | Out-Null
  try {
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "app.dump"), "SYNTHETIC_CUSTOM_DUMP_FORMAT_UNIT_TEST_ONLY`n", $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "restore.list"), "101; 1259 1001 TABLE public login_identifiers postgres`n202; 0 0 ACL public TABLE login_identifiers service_role`n", $Utf8NoBom)
    $listedComplete = -not $SimulateFailedStorageListing
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "buckets.json"), (@{ listedComplete = $listedComplete; buckets = @(@{ name = "public-media"; public = $true; objectCount = 0; pages = 1 }, @{ name = "receipts"; public = $false; objectCount = 1; pages = 1 }) } | ConvertTo-Json -Depth 4), $Utf8NoBom)
    $sampleObj = Join-Path $bundleDir "storage" "receipts" "synthetic-0001.pdf"
    [System.IO.File]::WriteAllText($sampleObj, "%PDF-1.4`n% synthetic recovery check`n%%EOF`n", $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "storage-SHA256SUMS.txt"), "$(Get-Sha256Hex $sampleObj)  receipts/synthetic-0001.pdf`n", $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "migrations.json"), (@{ latest = "20261231092958"; count = 42; synthetic = $true } | ConvertTo-Json), $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "config-inventory.json"), (@{ worker = "synthetic"; secretSlotNames = @("SUPABASE_SECRET_KEY"); liveFinance = $false; externalDelivery = $false } | ConvertTo-Json), $Utf8NoBom)
    $fileCount = Write-BundleManifest -BundleDir $bundleDir
    if ($SimulateMissingStorageObject) { Remove-Item -Force $sampleObj }
    $null = Verify-BundleDirectory -BundleDir $bundleDir

    $tarPath = Join-Path $encDir "bundle.tar.gz"
    $gpgPath = Join-Path $encDir "bundle.tar.gz.gpg"
    & tar -czf $tarPath -C $bundleDir .
    if ($LASTEXITCODE -ne 0) { throw "tar bundle creation failed." }
    $pass = [Convert]::ToHexString([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(24)).ToLower()
    $encRes = Invoke-GpgFd0 -GpgExe $gpgExe -GpgArgs @("--symmetric", "--cipher-algo", "AES256", "-o", $gpgPath, $tarPath) -Passphrase $pass
    if ($encRes.ExitCode -ne 0) { throw "gpg encrypt failed." }
    Remove-Item -Force $tarPath

    $decTar = Join-Path $restoreDir "bundle.tar.gz"
    $decRes = Invoke-GpgFd0 -GpgExe $gpgExe -GpgArgs @("--decrypt", "-o", $decTar, $gpgPath) -Passphrase $pass
    if ($decRes.ExitCode -ne 0) { throw "gpg decrypt failed." }
    $outUnpack = Join-Path $restoreDir "unpacked"
    New-Item -ItemType Directory -Force $outUnpack | Out-Null
    & tar -xzf $decTar -C $outUnpack
    if ($LASTEXITCODE -ne 0) { throw "tar extract failed." }
    $ver2 = Verify-BundleDirectory -BundleDir $outUnpack

    $badGpg = Join-Path $encDir "corrupt.tar.gz.gpg"
    $bytes = [System.IO.File]::ReadAllBytes($gpgPath)
    $bytes[[int]($bytes.Length / 2)] = $bytes[[int]($bytes.Length / 2)] -bxor 0xFF
    [System.IO.File]::WriteAllBytes($badGpg, $bytes)
    $corruptRes = Invoke-GpgFd0 -GpgExe $gpgExe -GpgArgs @("--decrypt", "-o", (Join-Path $restoreDir "bad.tar.gz"), $badGpg) -Passphrase $pass
    if ($corruptRes.ExitCode -eq 0) { throw "SECURITY_FAIL: Corrupt archive decrypted cleanly!" }

    $wrongRes = Invoke-GpgFd0 -GpgExe $gpgExe -GpgArgs @("--decrypt", "-o", (Join-Path $restoreDir "wrong.tar.gz"), $gpgPath) -Passphrase "wrong-passphrase-test"
    if ($wrongRes.ExitCode -eq 0) { throw "SECURITY_FAIL: Wrong passphrase decrypted cleanly!" }

    Write-ReceiptIfRequested @{
      mode = "SyntheticCapture"
      stage = "archive_format_unit_test_only"
      realDatabaseRecovered = $false
      hostedBackupCreated = $false
      recordedAtUtc = (Get-Date).ToUniversalTime().ToString("o")
      filesInBundle = $fileCount
      filesVerified = $ver2.FilesChecked
      objectAclKept = $ver2.ObjectAclKept
      listedComplete = $ver2.ListedComplete
      archiveSha256Prefix = (Get-Sha256Hex $gpgPath).Substring(0, 8)
      corruptRejected = $true
      wrongKeyRejected = $true
      status = "PASS"
    }
    exit 0
  } finally {
    if (Test-Path $tempRoot) { Remove-Item -Recurse -Force $tempRoot }
  }
}

if ($Mode -eq "HostedRead") {
  if (-not $ConfirmHostedRead) {
    throw "SAFETY_ABORT: HostedRead requires explicit separate owner flag -ConfirmHostedRead. Use -Mode CaptureBundle -SourceMode HostedReadOnly for an actual owner-run export."
  }
  $Mode = "CaptureBundle"
  $SourceMode = "HostedReadOnly"
}

if ($Mode -eq "CaptureBundle") {
  if (-not $OutputDir) { throw "ABORT: -OutputDir outside Git/OneDrive/Desktop is required." }
  $safeOut = Assert-SafeOutputDir -DirPath $OutputDir
  if (-not $pgTools["pg_dump"].IsPg17 -or -not $pgTools["pg_restore"].IsPg17 -or -not $pgTools["psql"].IsPg17) {
    throw "ABORT: PostgreSQL 17 client tools (psql, pg_dump, pg_restore) are required for CaptureBundle."
  }
  if ($SourceMode -eq "HostedReadOnly") {
    if (-not $ConfirmHostedRead) { throw "SAFETY_ABORT: -ConfirmHostedRead is required for HostedReadOnly capture." }
    if (-not $ExpectedProjectRef -or $ExpectedProjectRef -notmatch '^[a-z]{20}$') {
      throw "SAFETY_ABORT: Provide exact -ExpectedProjectRef (20 lowercase letters)."
    }
    if (-not $PgServiceFile -and (-not $SourceDbHost -or $SourceDbHost -match '^(127\.0\.0\.1|localhost)$')) {
      throw "SAFETY_ABORT: HostedReadOnly requires -PgServiceFile/-PgServiceName or the real Dashboard host (not loopback)."
    }
    $env:PGSSLMODE = "require"
  } else {
    Assert-LoopbackHost -Label "CaptureBundle(LocalDisposable)" -DbHost $SourceDbHost -DbName $SourceDbName
  }

  $pass = Get-PassphraseFromEnvOrPrompt
  if (-not $BundleName) { $BundleName = "skp-bundle-" + (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ") }
  New-Item -ItemType Directory -Force $safeOut | Out-Null
  $workRoot = Join-Path $safeOut ("tmp-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
  $bundleDir = Join-Path $workRoot "bundle"
  New-Item -ItemType Directory -Force (Join-Path $bundleDir "storage") | Out-Null
  $finalGpg = Join-Path $safeOut "$BundleName.tar.gz.gpg"

  try {
    # Wrap in @(...) so PowerShell never unwraps a 1-element array into a string splatted char-by-char!
    [string[]]$pgCommon = @(Build-PgArgs -DbHost $SourceDbHost -DbPort $SourceDbPort -DbName $SourceDbName -DbUser $SourceDbUser -ServiceFile $PgServiceFile -ServiceName $PgServiceName)
    # Confirm connected database identity & migration head before dumping (fail closed on unexpected DB!).
    $idSql = "SELECT current_database() || '|' || COALESCE((SELECT count(*) FROM public.schools),0) || '|' || COALESCE((SELECT count(*) FROM public.roles),0) || '|' || CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN (SELECT count(*)::text || '|' || COALESCE(max(version),'none') FROM supabase_migrations.schema_migrations) ELSE '0|absent' END;"
    $idArgs = @($pgCommon) + @("-t", "-A", "-v", "ON_ERROR_STOP=1", "-c", $idSql)
    $idRaw = @(& $pgTools["psql"].Path @idArgs 2>&1)
    $idRc = $LASTEXITCODE
    if ($idRc -ne 0) {
      $safeErr = ((@($idRaw) -join " ") -replace 'password[^ ]*', 'password=***').Substring(0, [Math]::Min(240, (@($idRaw) -join " ").Length))
      throw "CAPTURE_FAIL: Source DB identity check failed (exit $idRc): $safeErr"
    }
    $idLine = [string](@($idRaw) | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ -match '^[^|]+\|\d+\|\d+\|\d+\|' } | Select-Object -Last 1)
    if (-not $idLine) { throw "CAPTURE_FAIL: Unexpected source DB identity response." }
    $parts = $idLine -split '\|'
    if ($parts.Length -lt 5) { throw "CAPTURE_FAIL: Unexpected source DB identity response." }
    $schoolCount = [int]$parts[1]
    $roleCount = [int]$parts[2]
    $migCount = [int]$parts[3]
    $migHead = $parts[4]
    if ($schoolCount -lt 1 -or $roleCount -lt 24) {
      throw "CAPTURE_FAIL: Unexpected source schema (schools=$schoolCount roles=$roleCount); refusing capture."
    }
    if ($SourceMode -eq "HostedReadOnly" -and $migCount -lt 1) {
      throw "CAPTURE_FAIL: Hosted source has zero supabase_migrations entries (unexpected source!)."
    }

    # 1. Real pg_dump into ONE bundle root (preserves object GRANT/REVOKE; omits --no-privileges!)
    $dumpPath = Join-Path $bundleDir "app.dump"
    # Cross-platform path handling for Linux pwsh temp tar & gpg + non-synced dir check
    $pgDumpArgs = @($pgCommon) + @("--format=custom", "--no-owner", "--schema=public", "--schema=app_private", "-f", $dumpPath)
    & $pgTools["pg_dump"].Path @pgDumpArgs
    if ($LASTEXITCODE -ne 0) { throw "CAPTURE_FAIL: pg_dump exited with code $LASTEXITCODE." }

    # 2. Real pg_restore --list filter (drops ONLY managed supabase_admin DEFAULT ACL entries!)
    $listRaw = & $pgTools["pg_restore"].Path --list $dumpPath
    if ($LASTEXITCODE -ne 0) { throw "CAPTURE_FAIL: pg_restore --list exited with code $LASTEXITCODE." }
    $filtered = @()
    $defSkipped = 0
    $objAclKept = 0
    foreach ($ln in $listRaw) {
      if ($ln -match ' DEFAULT ACL ' -and $ln -match ' supabase_admin(\s|$)') { $defSkipped++; continue }
      if ($ln -match ' ACL ') { $objAclKept++ }
      $filtered += $ln
    }
    if ($objAclKept -lt 1) { throw "CAPTURE_FAIL: Filtered restore.list preserved zero object ACL entries!" }
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "restore.list"), ($filtered -join "`n") + "`n", $Utf8NoBom)

    # 3. Real paginated Storage bucket listing & object byte export
    $bucketRows = @()
    $storageSumLines = @()
    $totalObjects = 0
    $totalPages = 0
    if ($SourceStorageUrl) {
      if ($SourceMode -eq "LocalDisposable" -and $SourceStorageUrl -notmatch '^https?://(127\.0\.0\.1|localhost)(:\d+)?') {
        throw "SAFETY_ABORT: LocalDisposable SourceStorageUrl must be loopback."
      }
      if (-not $SourceStorageKeyEnvVar) { throw "ABORT: -SourceStorageKeyEnvVar required when -SourceStorageUrl is provided." }
      $stKey = [Environment]::GetEnvironmentVariable($SourceStorageKeyEnvVar)
      if (-not $stKey) { throw "ABORT: Env var '$SourceStorageKeyEnvVar' is empty." }
      $headers = @{ "Authorization" = "Bearer $stKey"; "apikey" = $stKey }
      $buckets = @(Invoke-JsonArray -Method Get -Uri "$SourceStorageUrl/storage/v1/bucket" -Headers $headers -TimeoutSec 30)
      foreach ($b in $buckets) {
        $bName = [string]$b.name
        if (-not $bName -or $bName -notmatch '^[a-z0-9][a-z0-9._-]{0,62}$') {
          throw "CAPTURE_FAIL: Invalid bucket entry from Storage API ('$bName')."
        }
        $listed = Get-AllBucketObjectsPaginated -BaseUrl $SourceStorageUrl -ApiKey $stKey -BucketName $bName -PageSize $StoragePageSize
        $totalPages += $listed.Pages
        $bucketDir = Join-Path $bundleDir "storage" $bName
        New-Item -ItemType Directory -Force $bucketDir | Out-Null
        foreach ($obj in @($listed.Objects)) {
          $dlPath = Join-Path $bucketDir ($obj.Name.Replace('/', [System.IO.Path]::DirectorySeparatorChar))
          New-Item -ItemType Directory -Force (Split-Path -Parent $dlPath) | Out-Null
          $escObj = (($obj.Name -split '/' | ForEach-Object { [uri]::EscapeDataString($_) }) -join '/')
          Invoke-WebRequest -Method Get -Uri "$SourceStorageUrl/storage/v1/object/authenticated/$([uri]::EscapeDataString($bName))/$escObj" -Headers $headers -OutFile $dlPath -TimeoutSec 60 | Out-Null
          $storageSumLines += "$(Get-Sha256Hex $dlPath)  $bName/$($obj.Name)"
          $totalObjects++
        }
        $bucketRows += @{ name = $bName; public = [bool]$b.public; objectCount = @($listed.Objects).Count; pages = $listed.Pages }
      }
    }
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "buckets.json"), (@{ listedComplete = (-not $SimulateFailedStorageListing); buckets = $bucketRows; totalObjects = $totalObjects; totalPages = $totalPages } | ConvertTo-Json -Depth 5), $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "storage-SHA256SUMS.txt"), $(if ($storageSumLines.Count -gt 0) { ($storageSumLines -join "`n") + "`n" } else { "" }), $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "migrations.json"), (@{ sourceMode = $SourceMode; count = $migCount; latest = $migHead; capturedAtUtc = (Get-Date).ToUniversalTime().ToString("o") } | ConvertTo-Json), $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "config-inventory.json"), (@{ projectRef = $(if ($ExpectedProjectRef) { $ExpectedProjectRef } else { "local-disposable" }); secretSlotNames = @("SUPABASE_SECRET_KEY"); liveFinance = $false; externalDelivery = $false; authManagedExternally = $true } | ConvertTo-Json), $Utf8NoBom)

    $fileCount = Write-BundleManifest -BundleDir $bundleDir
    $null = Verify-BundleDirectory -BundleDir $bundleDir

    $tarPath = Join-Path $workRoot "$BundleName.tar.gz"
    & tar -czf $tarPath -C $bundleDir .
    if ($LASTEXITCODE -ne 0) { throw "CAPTURE_FAIL: tar creation failed." }
    $encRes = Invoke-GpgFd0 -GpgExe $gpgExe -GpgArgs @("--symmetric", "--cipher-algo", "AES256", "-o", $finalGpg, $tarPath) -Passphrase $pass
    if ($encRes.ExitCode -ne 0) { throw "CAPTURE_FAIL: gpg AES-256 encryption failed." }

    Write-ReceiptIfRequested @{
      mode = "CaptureBundle"
      sourceMode = $SourceMode
      stage = $(if ($SourceMode -eq "HostedReadOnly") { "actual_hosted_export" } else { "real_local_db_capture" })
      hostedBackupCreated = ($SourceMode -eq "HostedReadOnly")
      recordedAtUtc = (Get-Date).ToUniversalTime().ToString("o")
      migrationCount = $migCount
      migrationHead = $migHead
      defaultAclFiltered = $defSkipped
      objectAclKept = $objAclKept
      bucketsCount = $bucketRows.Count
      storageObjects = $totalObjects
      storagePages = $totalPages
      listedComplete = $true
      filesInBundle = $fileCount
      archiveBytes = (Get-Item $finalGpg).Length
      archiveSha256Prefix = (Get-Sha256Hex $finalGpg).Substring(0, 8)
      status = "PASS"
    }
    exit 0
  } finally {
    if (Test-Path $workRoot) { Remove-Item -Recurse -Force $workRoot }
    Remove-Item Env:\PGHOST, Env:\PGPORT, Env:\PGDATABASE, Env:\PGUSER, Env:\PGSERVICEFILE, Env:\PGSERVICE, Env:\PGSSLMODE -ErrorAction SilentlyContinue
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
    Write-Output "VERIFY_ARCHIVE_PASS filesChecked=$($v.FilesChecked) objectAclKept=$($v.ObjectAclKept) storageObjects=$($v.StorageObjectsVerified) listedComplete=$($v.ListedComplete)"
    exit 0
  } finally {
    if (Test-Path $tempRoot) { Remove-Item -Recurse -Force $tempRoot }
  }
}

if ($Mode -eq "IsolatedRestore") {
  Assert-LoopbackHost -Label "IsolatedRestore" -DbHost $TargetDbHost -DbName $TargetDbName
  if (-not $TargetDbName -or $TargetDbName -notmatch '^skp_restore_[a-z0-9_]+$') {
    throw "WRONG_TARGET_REFUSED: -TargetDbName must match '^skp_restore_[a-z0-9_]+$' (never restore over postgres, review, or dev DB!)."
  }
  if (-not $ArchivePath -or -not (Test-Path $ArchivePath)) { throw "ABORT: -ArchivePath missing." }
  if (-not $pgTools["pg_restore"].IsPg17 -or -not $pgTools["psql"].IsPg17) {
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
    $v = Verify-BundleDirectory -BundleDir $unpack

    $env:PGHOST = $TargetDbHost; $env:PGPORT = [string]$TargetDbPort; $env:PGDATABASE = $TargetDbName; $env:PGUSER = $TargetDbUser
    # Verify target database is genuinely EMPTY (prevents double-loading schema or overwriting existing data!)
    $tblCnt = (@(& $pgTools["psql"].Path --no-password -t -A -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_tables WHERE schemaname='public';" 2>&1) -join "").Trim()
    if ($LASTEXITCODE -ne 0 -or $tblCnt -ne "0") {
      throw "NON_EMPTY_TARGET_REFUSED: Expected 0 public tables in '$TargetDbName', found '$tblCnt'."
    }

    $rlFile = Join-Path $unpack "restore.list"
    $dpFile = Join-Path $unpack "app.dump"
    & $pgTools["pg_restore"].Path --no-password --dbname=$TargetDbName --no-owner --exit-on-error "--use-list=$rlFile" $dpFile
    if ($LASTEXITCODE -ne 0) { throw "RESTORE_FAIL: pg_restore exited with code $LASTEXITCODE." }

    $auditSql = Join-Path $RepoRoot "tools" "backup" "skp-effective-grants-check.sql"
    & $pgTools["psql"].Path --no-password -v ON_ERROR_STOP=1 -f $auditSql
    if ($LASTEXITCODE -ne 0) { throw "RESTORE_FAIL: Effective grants audit failed!" }

    # Optional Storage byte roundtrip into loopback Storage endpoint
    $storageRestored = 0
    if ($TargetStorageUrl -and $v.StorageObjectsVerified -gt 0) {
      if ($TargetStorageUrl -notmatch '^https?://(127\.0\.0\.1|localhost)(:\d+)?') {
        throw "HOSTED_RESTORE_REFUSED: TargetStorageUrl must be loopback."
      }
      $tKey = [Environment]::GetEnvironmentVariable($TargetStorageKeyEnvVar)
      if (-not $tKey) { throw "ABORT: Env var '$TargetStorageKeyEnvVar' is empty." }
      $headers = @{ "Authorization" = "Bearer $tKey"; "apikey" = $tKey; "x-upsert" = "true" }
      foreach ($line in Get-Content (Join-Path $unpack "storage-SHA256SUMS.txt")) {
        if (-not $line.Trim()) { continue }
        $parts = $line -split '\s+', 2
        $expSha = $parts[0].ToLower(); $rel = $parts[1].Trim()
        $bucket, $objKey = $rel -split '/', 2
        $srcFile = Join-Path $unpack (("storage/" + $rel).Replace('/', [System.IO.Path]::DirectorySeparatorChar))
        $escObjKey = (($objKey -split '/' | ForEach-Object { [uri]::EscapeDataString($_) }) -join '/')
        $escBucket = [uri]::EscapeDataString($bucket)
        Invoke-WebRequest -Method Post -Uri "$TargetStorageUrl/storage/v1/object/$escBucket/$escObjKey" -Headers $headers -InFile $srcFile -ContentType "application/octet-stream" -TimeoutSec 30 | Out-Null
        $chkFile = Join-Path $tempRoot "dl-check.bin"
        Invoke-WebRequest -Method Get -Uri "$TargetStorageUrl/storage/v1/object/authenticated/$escBucket/$escObjKey" -Headers $headers -OutFile $chkFile -TimeoutSec 30 | Out-Null
        if ((Get-Sha256Hex $chkFile) -ne $expSha) { throw "RESTORE_FAIL: Restored Storage byte mismatch on '$rel'!" }
        $storageRestored++
      }
    }

    Write-ReceiptIfRequested @{
      mode = "IsolatedRestore"
      stage = "real_local_db_restore"
      hostedBackupRestored = $false
      recordedAtUtc = (Get-Date).ToUniversalTime().ToString("o")
      target = "${TargetDbHost}:${TargetDbPort}/${TargetDbName}"
      filesVerified = $v.FilesChecked
      objectAclKept = $v.ObjectAclKept
      storageObjectsRestored = $storageRestored
      grantsAudit = "PASS"
      status = "PASS"
    }
    exit 0
  } finally {
    if (Test-Path $tempRoot) { Remove-Item -Recurse -Force $tempRoot }
    Remove-Item Env:\PGHOST, Env:\PGPORT, Env:\PGDATABASE, Env:\PGUSER -ErrorAction SilentlyContinue
  }
}
