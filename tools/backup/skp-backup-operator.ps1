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
  [switch]$DbOnlyPartial,
  [switch]$DbOnlyPartialRestore,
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

function Lock-PrivateTempDir {
  param([string]$DirPath)
  if ($IsWindows -or $env:OS -eq "Windows_NT") {
    $user = if ($env:USERDOMAIN) { "$($env:USERDOMAIN)\$($env:USERNAME)" } else { $env:USERNAME }
    if ($user) { & icacls $DirPath /inheritance:r /grant:r "${user}:(OI)(CI)F" 2>&1 | Out-Null }
  } else {
    & chmod 700 $DirPath 2>&1 | Out-Null
  }
}

function Get-NormalizedOrigin {
  param([string]$Url, [string]$Label)
  if (-not $Url) { return "" }
  $u = $null
  if (-not [Uri]::TryCreate($Url.Trim(), [UriKind]::Absolute, [ref]$u)) {
    throw "PROVENANCE_FAIL: Invalid URL for $Label."
  }
  if ($u.Scheme -notin @("http", "https")) {
    throw "PROVENANCE_FAIL: Unsupported URL scheme '$($u.Scheme)' for $Label."
  }
  if ($u.Port -lt 1 -or $u.Port -gt 65535) {
    throw "PROVENANCE_FAIL: Invalid port for $Label."
  }
  $defaultPort = ($u.Scheme -eq "https" -and $u.Port -eq 443) -or ($u.Scheme -eq "http" -and $u.Port -eq 80)
  return $(if ($defaultPort) { "$($u.Scheme.ToLower())://$($u.Host.ToLower())" } else { "$($u.Scheme.ToLower())://$($u.Host.ToLower()):$($u.Port)" })
}

function Get-CanonicalOriginKey {
  param([string]$OriginUrl)
  if (-not $OriginUrl) { return "" }
  $u = $null
  if (-not [Uri]::TryCreate($OriginUrl.Trim(), [UriKind]::Absolute, [ref]$u)) { return $OriginUrl.Trim().ToLower() }
  $h = $u.Host.ToLower().Trim('[', ']')
  if ($h -in @("localhost", "127.0.0.1", "::1", "0.0.0.0")) { $h = "__loopback__" }
  return "$($u.Scheme.ToLower())://$h`:$($u.Port)"
}

function Get-CanonicalHostKey {
  param([string]$DbHost)
  $h = ($DbHost ?? "").Trim().ToLower().Trim('[', ']')
  if ($h -in @("localhost", "127.0.0.1", "::1", "0.0.0.0")) { return "__loopback__" }
  return $h
}

function Parse-PgServiceSection {
  param([string]$FilePath, [string]$ServiceName)
  if (-not $FilePath -or -not (Test-Path $FilePath)) {
    throw "PROVENANCE_FAIL: -PgServiceFile not found."
  }
  $inSection = $false
  $cfg = @{}
  foreach ($rawLine in (Get-Content -Path $FilePath -Encoding UTF8)) {
    $line = $rawLine.Trim()
    if (-not $line -or $line.StartsWith("#")) { continue }
    if ($line -match '^\[([^\]]+)\]$') {
      $inSection = ($Matches[1].Trim() -eq $ServiceName)
      continue
    }
    if ($inSection -and $line -match '^([a-z_]+)\s*=\s*(.*)$') {
      $k = $Matches[1].ToLower()
      $v = $Matches[2].Trim()
      # Never capture or echo password values from a service file!
      if ($k -ne "password") { $cfg[$k] = $v }
    }
  }
  if ($cfg.Count -eq 0) {
    throw "PROVENANCE_FAIL: Service section '[$ServiceName]' not found or empty in pg_service.conf."
  }
  return $cfg
}

function Assert-HostedProvenance {
  param(
    [string]$ProjectRef,
    [string]$EffHost,
    [int]$EffPort,
    [string]$EffUser,
    [string]$EffSslMode,
    [string]$StorageUrl,
    [bool]$PartialDbOnly
  )
  if (-not $ProjectRef -or $ProjectRef -notmatch '^[a-z]{20}$') {
    throw "PROVENANCE_FAIL: Provide exact -ExpectedProjectRef (20 lowercase letters)."
  }
  if (-not $EffHost -or $EffHost -match '^(127\.0\.0\.1|localhost)$') {
    throw "PROVENANCE_FAIL: HostedReadOnly effective DB host must not be loopback."
  }
  if ($EffPort -lt 1 -or $EffPort -gt 65535) {
    throw "PROVENANCE_FAIL: Effective DB port $EffPort is out of range."
  }
  if ($EffSslMode -notin @("require", "verify-ca", "verify-full")) {
    throw "PROVENANCE_FAIL: HostedReadOnly requires sslmode=require|verify-ca|verify-full (got '$EffSslMode')."
  }
  $hLow = $EffHost.ToLower()
  $uLow = $EffUser.ToLower()
  $directOk = ($hLow -eq "db.$ProjectRef.supabase.co")
  $poolerOk = ($hLow -match '^[a-z0-9-]+\.pooler\.supabase\.com$' -and $uLow -match "\.$ProjectRef$")
  if (-not $directOk -and -not $poolerOk) {
    throw "PROVENANCE_FAIL: Effective DB connection (host/user) does NOT match ExpectedProjectRef '$ProjectRef'."
  }
  if (-not $PartialDbOnly) {
    if (-not $StorageUrl) {
      throw "PROVENANCE_FAIL: Full HostedReadOnly capture requires -SourceStorageUrl (or pass -DbOnlyPartial explicitly)."
    }
    $stOrigin = Get-NormalizedOrigin -Url $StorageUrl -Label "SourceStorageUrl"
    $expectedOrigin = "https://$ProjectRef.supabase.co"
    if ($stOrigin -ne $expectedOrigin) {
      throw "PROVENANCE_FAIL: SourceStorageUrl origin '$stOrigin' does NOT match '$expectedOrigin'."
    }
  }
}

function Assert-SafeObjectRelPath {
  param([string]$RelPath, [string]$Context)
  if ([string]::IsNullOrWhiteSpace($RelPath)) { throw "VERIFY_FAIL: Empty object path in $Context." }
  if ($RelPath.StartsWith("/") -or $RelPath.Contains("\") -or $RelPath.Contains([char]0)) {
    throw "VERIFY_FAIL: Unsafe object path '$RelPath' in $Context."
  }
  foreach ($seg in ($RelPath -split '/')) {
    if (-not $seg -or $seg -eq "." -or $seg -eq "..") {
      throw "VERIFY_FAIL: Path traversal or empty segment in '$RelPath' ($Context)."
    }
  }
}

function Verify-BundleDirectory {
  param([string]$BundleDir, [switch]$AllowPartial)
  $sumFile = Join-Path $BundleDir "SHA256SUMS.txt"
  if (-not (Test-Path $sumFile)) { throw "VERIFY_FAIL: Missing SHA256SUMS.txt" }
  $checked = 0
  $seenManifest = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
  foreach ($line in (Get-Content -Path $sumFile -Encoding UTF8)) {
    if (-not $line.Trim()) { continue }
    if ($line -notmatch '^([0-9a-fA-F]{64})\s+(.+)$') { throw "VERIFY_FAIL: Malformed SHA256SUMS line." }
    $exp = $Matches[1].ToLower()
    $rel = $Matches[2].Trim()
    Assert-SafeObjectRelPath -RelPath $rel -Context "SHA256SUMS.txt"
    if (-not $seenManifest.Add($rel)) { throw "VERIFY_FAIL: Duplicate/colliding path '$rel' in SHA256SUMS.txt" }
    $target = Join-Path $BundleDir ($rel.Replace('/', [System.IO.Path]::DirectorySeparatorChar))
    if (-not (Test-Path $target)) { throw "VERIFY_FAIL: Missing file '$rel' listed in SHA256SUMS.txt" }
    if ((Get-Sha256Hex $target) -ne $exp) { throw "VERIFY_FAIL: SHA-256 mismatch on '$rel'" }
    $checked++
  }
  $bucketsPath = Join-Path $BundleDir "buckets.json"
  if (-not (Test-Path $bucketsPath)) { throw "VERIFY_FAIL: Missing buckets.json" }
  $bucketsMeta = Get-Content -Path $bucketsPath -Raw -Encoding UTF8 | ConvertFrom-Json -Depth 10
  $archiveKind = if ($bucketsMeta.PSObject.Properties['archiveKind'] -and $bucketsMeta.archiveKind) { [string]$bucketsMeta.archiveKind } else { "full" }
  $isPartial = ($archiveKind -eq "db_only_partial")
  if ($isPartial) {
    if (-not $AllowPartial) {
      throw "PARTIAL_ARCHIVE_REFUSED: Archive is db_only_partial (no Storage export); cannot pass full recovery verification."
    }
  } else {
    if (-not $bucketsMeta.listedComplete) {
      throw "VERIFY_FAIL: Storage listing was NOT complete (listedComplete=false); cannot treat as empty bucket!"
    }
    if ($bucketsMeta.PSObject.Properties['storageComplete'] -and -not $bucketsMeta.storageComplete) {
      throw "VERIFY_FAIL: Storage export incomplete (storageComplete=false)."
    }
  }

  $storageSum = Join-Path $BundleDir "storage-SHA256SUMS.txt"
  if (-not (Test-Path $storageSum)) { throw "VERIFY_FAIL: Missing storage-SHA256SUMS.txt" }
  $storageCount = 0
  $storageBytesTotal = 0L
  $seenStorage = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
  $shaMap = @{}
  foreach ($line in (Get-Content -Path $storageSum -Encoding UTF8)) {
    if (-not $line.Trim()) { continue }
    if ($line -notmatch '^([0-9a-fA-F]{64})\s+(.+)$') { throw "VERIFY_FAIL: Malformed storage-SHA256SUMS line." }
    $exp = $Matches[1].ToLower()
    $rel = $Matches[2].Trim()
    Assert-SafeObjectRelPath -RelPath $rel -Context "storage-SHA256SUMS.txt"
    if ($rel -notmatch '^[^/]+/.+$') { throw "VERIFY_FAIL: Storage entry missing bucket/object separator: '$rel'." }
    if (-not $seenStorage.Add($rel)) { throw "VERIFY_FAIL: Duplicate/colliding Storage object path '$rel'." }
    $objPath = Join-Path $BundleDir (("storage/" + $rel).Replace('/', [System.IO.Path]::DirectorySeparatorChar))
    if (-not (Test-Path $objPath)) { throw "VERIFY_FAIL: Missing Storage object '$rel'" }
    if ((Get-Sha256Hex $objPath) -ne $exp) { throw "VERIFY_FAIL: Storage checksum mismatch on '$rel'" }
    $len = (Get-Item $objPath).Length
    $shaMap[$rel] = [PSCustomObject]@{ Sha = $exp; Size = $len }
    $storageBytesTotal += $len
    $storageCount++
  }

  # Cross-check disk files, buckets.json object counts, sizes, and SHA-256 inventory!
  $storageRoot = Join-Path $BundleDir "storage"
  $diskFiles = @()
  if (Test-Path $storageRoot) {
    $diskFiles = @(Get-ChildItem -Path $storageRoot -File -Recurse)
  }
  if ($diskFiles.Count -ne $storageCount) {
    throw "VERIFY_FAIL: Storage disk object count ($($diskFiles.Count)) != storage-SHA256SUMS count ($storageCount)."
  }
  if (-not $isPartial) {
    $metaCount = 0
    $metaBytes = 0L
    $seenMeta = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($b in @($bucketsMeta.buckets)) {
      $bName = [string]$b.name
      if (-not $bName -or $bName -notmatch '^[a-z0-9][a-z0-9._-]{0,62}$') {
        throw "VERIFY_FAIL: Invalid bucket name '$bName' in buckets.json."
      }
      $bObjs = @(if ($b.PSObject.Properties['objects'] -and $null -ne $b.objects) { $b.objects })
      if ([int]$b.objectCount -ne @($bObjs).Count) {
        throw "VERIFY_FAIL: Bucket '$bName' objectCount ($($b.objectCount)) != objects array length ($(@($bObjs).Count))."
      }
      foreach ($o in $bObjs) {
        $relKey = "$bName/$($o.path)"
        Assert-SafeObjectRelPath -RelPath $relKey -Context "buckets.json"
        if (-not $seenMeta.Add($relKey)) { throw "VERIFY_FAIL: Duplicate/colliding Storage object '$relKey' in buckets.json." }
        if (-not $shaMap.ContainsKey($relKey)) { throw "VERIFY_FAIL: Object '$relKey' in buckets.json missing from storage-SHA256SUMS.txt." }
        if ([long]$o.size -ne $shaMap[$relKey].Size) {
          throw "VERIFY_FAIL: Byte-size mismatch on '$relKey' (manifest=$($o.size) disk=$($shaMap[$relKey].Size))."
        }
        if (([string]$o.sha256).ToLower() -ne $shaMap[$relKey].Sha) {
          throw "VERIFY_FAIL: SHA-256 mismatch on '$relKey' between buckets.json and storage-SHA256SUMS.txt."
        }
        $metaBytes += [long]$o.size
        $metaCount++
      }
    }
    if ($metaCount -ne $storageCount) {
      throw "VERIFY_FAIL: buckets.json object total ($metaCount) != storage-SHA256SUMS total ($storageCount)."
    }
    if ($bucketsMeta.PSObject.Properties['totalObjects'] -and [int]$bucketsMeta.totalObjects -ne $storageCount) {
      throw "VERIFY_FAIL: buckets.json totalObjects ($($bucketsMeta.totalObjects)) != verified ($storageCount)."
    }
    if ($bucketsMeta.PSObject.Properties['totalBytes'] -and [long]$bucketsMeta.totalBytes -ne $metaBytes) {
      throw "VERIFY_FAIL: buckets.json totalBytes ($($bucketsMeta.totalBytes)) != verified ($metaBytes)."
    }
  }

  $srcStorageOrigin = ""
  $srcDbClusterId = ""
  $srcDbHostPortName = ""
  $cfgPath = Join-Path $BundleDir "config-inventory.json"
  if (Test-Path $cfgPath) {
    $cfgMeta = Get-Content -Path $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($cfgMeta.PSObject.Properties['sourceStorageOrigin'] -and $cfgMeta.sourceStorageOrigin) {
      $srcStorageOrigin = [string]$cfgMeta.sourceStorageOrigin
    }
    if ($cfgMeta.PSObject.Properties['sourceDbHostPortName'] -and $cfgMeta.sourceDbHostPortName) {
      $srcDbHostPortName = [string]$cfgMeta.sourceDbHostPortName
    }
  }
  $migPath = Join-Path $BundleDir "migrations.json"
  if (Test-Path $migPath) {
    $migMeta = Get-Content -Path $migPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($migMeta.PSObject.Properties['systemIdentifier'] -and $migMeta.systemIdentifier) {
      $srcDbClusterId = [string]$migMeta.systemIdentifier
    }
  }

  $rlPath = Join-Path $BundleDir "restore.list"
  if (-not (Test-Path $rlPath)) { throw "VERIFY_FAIL: Missing restore.list" }
  $rlLines = @(Get-Content -Path $rlPath -Encoding UTF8)
  $objAclCount = @($rlLines | Where-Object { $_ -match ' ACL ' }).Count
  $badDefAcl = @($rlLines | Where-Object { $_ -match ' DEFAULT ACL ' -and $_ -match ' supabase_admin(\s|$)' }).Count
  if ($badDefAcl -gt 0) { throw "VERIFY_FAIL: restore.list still contains managed supabase_admin DEFAULT ACL entries!" }
  if ($objAclCount -lt 1) { throw "VERIFY_FAIL: restore.list preserved zero object ACL entries!" }
  return [PSCustomObject]@{
    FilesChecked = $checked
    ObjectAclKept = $objAclCount
    StorageObjectsVerified = $storageCount
    StorageBytesVerified = $storageBytesTotal
    ListedComplete = (-not $isPartial)
    ArchiveKind = $archiveKind
    Buckets = @($bucketsMeta.buckets)
    SourceStorageOrigin = $srcStorageOrigin
    SourceDbClusterId = $srcDbClusterId
    SourceDbHostPortName = $srcDbHostPortName
  }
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
        $ct = if ($it.PSObject.Properties['metadata'] -and $it.metadata -and $it.metadata.PSObject.Properties['mimetype'] -and $it.metadata.mimetype) { [string]$it.metadata.mimetype } else { "" }
        $upd = if ($it.PSObject.Properties['updated_at'] -and $it.updated_at) { [string]$it.updated_at } else { "" }
        $collected.Add([PSCustomObject]@{ Name = $objPath; Size = $sz; ContentType = $ct; UpdatedAt = $upd })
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
  $listedComplete = -not $SimulateFailedStorageListing
  $sampleObj = Join-Path $bundleDir "storage" "receipts" "synthetic-0001.pdf"
  New-Item -ItemType Directory -Force $restoreDir, $encDir, (Join-Path $bundleDir "storage" "receipts") | Out-Null
  Lock-PrivateTempDir -DirPath $tempRoot
  try {
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "app.dump"), "SYNTHETIC_CUSTOM_DUMP_FORMAT_UNIT_TEST_ONLY`n", $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "restore.list"), "101; 1259 1001 TABLE public login_identifiers postgres`n202; 0 0 ACL public TABLE login_identifiers service_role`n", $Utf8NoBom)
    [System.IO.File]::WriteAllText($sampleObj, "%PDF-1.4`n% synthetic recovery check`n%%EOF`n", $Utf8NoBom)
    $sampleSha = Get-Sha256Hex $sampleObj
    $sampleSz = (Get-Item $sampleObj).Length
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "buckets.json"), (@{
      archiveKind = $(if ($DbOnlyPartial) { "db_only_partial" } else { "full" })
      listedComplete = $(if ($DbOnlyPartial) { $false } else { $listedComplete })
      storageComplete = $(if ($DbOnlyPartial) { $false } else { $listedComplete })
      totalObjects = 1
      totalBytes = $sampleSz
      buckets = @(
        @{ name = "public-media"; public = $true; objectCount = 0; totalBytes = 0; pages = 1; objects = @() },
        @{ name = "receipts"; public = $false; objectCount = 1; totalBytes = $sampleSz; pages = 1; objects = @(@{ path = "synthetic-0001.pdf"; size = $sampleSz; sha256 = $sampleSha }) }
      )
    } | ConvertTo-Json -Depth 6), $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "storage-SHA256SUMS.txt"), "$sampleSha  receipts/synthetic-0001.pdf`n", $Utf8NoBom)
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
  $sourceStorageOrigin = ""
  if ($SourceMode -eq "HostedReadOnly") {
    if (-not $ConfirmHostedRead) { throw "SAFETY_ABORT: -ConfirmHostedRead is required for HostedReadOnly capture." }
    if ($PgServiceFile) {
      if (-not $PgServiceName) { throw "PROVENANCE_FAIL: -PgServiceName is required alongside -PgServiceFile." }
      $svcCfg = Parse-PgServiceSection -FilePath $PgServiceFile -ServiceName $PgServiceName
      $effHost = if ($svcCfg.ContainsKey("host")) { $svcCfg["host"] } else { "" }
      $effPort = if ($svcCfg.ContainsKey("port")) { [int]$svcCfg["port"] } else { 5432 }
      $effUser = if ($svcCfg.ContainsKey("user")) { $svcCfg["user"] } else { "" }
      $effSsl  = if ($svcCfg.ContainsKey("sslmode")) { $svcCfg["sslmode"].ToLower() } else { "require" }
    } else {
      $effHost = $SourceDbHost
      $effPort = $SourceDbPort
      $effUser = $SourceDbUser
      $effSsl  = "require"
    }
    Assert-HostedProvenance -ProjectRef $ExpectedProjectRef -EffHost $effHost -EffPort $effPort -EffUser $effUser -EffSslMode $effSsl -StorageUrl $SourceStorageUrl -PartialDbOnly ([bool]$DbOnlyPartial)
    $env:PGSSLMODE = $effSsl
  } else {
    Assert-LoopbackHost -Label "CaptureBundle(LocalDisposable)" -DbHost $SourceDbHost -DbName $SourceDbName
    if (-not $DbOnlyPartial -and -not $SourceStorageUrl) {
      throw "STORAGE_CONFIG_REQUIRED: Full CaptureBundle requires -SourceStorageUrl and -SourceStorageKeyEnvVar (or pass -DbOnlyPartial explicitly)."
    }
  }
  if (-not $DbOnlyPartial) {
    if (-not $SourceStorageKeyEnvVar) { throw "STORAGE_CONFIG_REQUIRED: -SourceStorageKeyEnvVar is required for full capture." }
    $sourceStorageOrigin = Get-NormalizedOrigin -Url $SourceStorageUrl -Label "SourceStorageUrl"
    if ($SourceMode -eq "LocalDisposable" -and $sourceStorageOrigin -notmatch '^https?://(127\.0\.0\.1|localhost)(:\d+)?$') {
      throw "SAFETY_ABORT: LocalDisposable SourceStorageUrl must be loopback."
    }
    if (-not [Environment]::GetEnvironmentVariable($SourceStorageKeyEnvVar)) {
      throw "ABORT: Env var '$SourceStorageKeyEnvVar' is empty."
    }
  }

  $pass = Get-PassphraseFromEnvOrPrompt
  if (-not $BundleName) { $BundleName = "skp-bundle-" + (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ") }
  New-Item -ItemType Directory -Force $safeOut | Out-Null
  $workRoot = Join-Path $safeOut ("tmp-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
  $bundleDir = Join-Path $workRoot "bundle"
  New-Item -ItemType Directory -Force (Join-Path $bundleDir "storage") | Out-Null
  Lock-PrivateTempDir -DirPath $workRoot
  $finalGpg = Join-Path $safeOut "$BundleName.tar.gz.gpg"

  $capSw = [System.Diagnostics.Stopwatch]::StartNew()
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

    # Best-effort cluster system_identifier (works on local PG17; safely blank if restricted on managed host)
    $sysId = ""
    try {
      $sysArgs = @($pgCommon) + @("-t", "-A", "-c", "SELECT system_identifier::text FROM pg_control_system();")
      $sysOut = ((@(& $pgTools["psql"].Path @sysArgs 2>$null) -join "").Trim())
      if ($LASTEXITCODE -eq 0 -and $sysOut -match '^\d+$') { $sysId = $sysOut }
    } catch { $sysId = "" }
    $srcDbIdentity = "$(Get-CanonicalHostKey -DbHost $(if ($SourceMode -eq 'HostedReadOnly') { $effHost } else { $SourceDbHost })):$(if ($SourceMode -eq 'HostedReadOnly') { $effPort } else { $SourceDbPort })/$($parts[0])"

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

    # 3. Real paginated Storage bucket listing & object byte export (strictly required unless -DbOnlyPartial!)
    $bucketRows = @()
    $storageSumLines = @()
    $totalObjects = 0
    $totalBytes = 0L
    $totalPages = 0
    if (-not $DbOnlyPartial) {
      $stKey = [Environment]::GetEnvironmentVariable($SourceStorageKeyEnvVar)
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
        $bObjs = @()
        $bBytes = 0L
        foreach ($obj in @($listed.Objects)) {
          Assert-SafeObjectRelPath -RelPath "$bName/$($obj.Name)" -Context "Storage listing"
          $dlPath = Join-Path $bucketDir ($obj.Name.Replace('/', [System.IO.Path]::DirectorySeparatorChar))
          New-Item -ItemType Directory -Force (Split-Path -Parent $dlPath) | Out-Null
          $escObj = (($obj.Name -split '/' | ForEach-Object { [uri]::EscapeDataString($_) }) -join '/')
          Invoke-WebRequest -Method Get -Uri "$SourceStorageUrl/storage/v1/object/authenticated/$([uri]::EscapeDataString($bName))/$escObj" -Headers $headers -OutFile $dlPath -TimeoutSec 60 | Out-Null
          $objSha = Get-Sha256Hex $dlPath
          $objSize = (Get-Item $dlPath).Length
          $bObjs += @{ path = $obj.Name; size = $objSize; sha256 = $objSha; contentType = [string]$obj.ContentType }
          $bBytes += $objSize
          $totalBytes += $objSize
          $storageSumLines += "$objSha  $bName/$($obj.Name)"
          $totalObjects++
        }
        # Re-list bucket to detect concurrent source changes during export!
        $listedAfter = Get-AllBucketObjectsPaginated -BaseUrl $SourceStorageUrl -ApiKey $stKey -BucketName $bName -PageSize $StoragePageSize
        $sigBefore = (@($listed.Objects) | ForEach-Object { "$($_.Name)|$($_.Size)|$($_.UpdatedAt)" } | Sort-Object) -join "`n"
        $sigAfter  = (@($listedAfter.Objects) | ForEach-Object { "$($_.Name)|$($_.Size)|$($_.UpdatedAt)" } | Sort-Object) -join "`n"
        if ($sigBefore -ne $sigAfter) {
          throw "SOURCE_CHANGED_DURING_CAPTURE: Bucket '$bName' changed while downloading objects; retry during a quiet window."
        }
        $fLim = if ($b.PSObject.Properties['file_size_limit'] -and $null -ne $b.file_size_limit) { [long]$b.file_size_limit } else { $null }
        $aMime = if ($b.PSObject.Properties['allowed_mime_types'] -and $null -ne $b.allowed_mime_types) { @($b.allowed_mime_types) } else { $null }
        $bucketRows += @{ name = $bName; public = [bool]$b.public; fileSizeLimit = $fLim; allowedMimeTypes = $aMime; objectCount = $bObjs.Count; totalBytes = $bBytes; pages = $listed.Pages; objects = $bObjs }
      }
    }
    $storageComplete = (-not $DbOnlyPartial -and -not $SimulateFailedStorageListing)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "buckets.json"), (@{
      archiveKind = $(if ($DbOnlyPartial) { "db_only_partial" } else { "full" })
      listedComplete = $storageComplete
      storageComplete = $storageComplete
      buckets = $bucketRows
      totalObjects = $totalObjects
      totalBytes = $totalBytes
      totalPages = $totalPages
    } | ConvertTo-Json -Depth 6), $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "storage-SHA256SUMS.txt"), $(if ($storageSumLines.Count -gt 0) { ($storageSumLines -join "`n") + "`n" } else { "" }), $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "migrations.json"), (@{ sourceMode = $SourceMode; count = $migCount; latest = $migHead; systemIdentifier = $sysId; capturedAtUtc = (Get-Date).ToUniversalTime().ToString("o") } | ConvertTo-Json), $Utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $bundleDir "config-inventory.json"), (@{
      projectRef = $(if ($ExpectedProjectRef) { $ExpectedProjectRef } else { "local-disposable" })
      sourceStorageOrigin = $sourceStorageOrigin
      sourceDbHostPortName = $srcDbIdentity
      secretSlotNames = @("SUPABASE_SECRET_KEY")
      liveFinance = $false
      externalDelivery = $false
      managedDependenciesNotInArchive = @("auth.users_passwords_and_totp_mfa", "storage.objects_rls_policies", "cloudflare_worker_secrets_and_env", "supabase_extensions_and_migrations_history")
    } | ConvertTo-Json -Depth 4), $Utf8NoBom)

    $fileCount = Write-BundleManifest -BundleDir $bundleDir
    $null = Verify-BundleDirectory -BundleDir $bundleDir -AllowPartial:([bool]$DbOnlyPartial)

    $tarPath = Join-Path $workRoot "$BundleName.tar.gz"
    & tar -czf $tarPath -C $bundleDir .
    if ($LASTEXITCODE -ne 0) { throw "CAPTURE_FAIL: tar creation failed." }
    $encRes = Invoke-GpgFd0 -GpgExe $gpgExe -GpgArgs @("--symmetric", "--cipher-algo", "AES256", "-o", $finalGpg, $tarPath) -Passphrase $pass
    if ($encRes.ExitCode -ne 0) { throw "CAPTURE_FAIL: gpg AES-256 encryption failed." }

    $capSw.Stop()
    Write-ReceiptIfRequested @{
      mode = "CaptureBundle"
      sourceMode = $SourceMode
      archiveKind = $(if ($DbOnlyPartial) { "db_only_partial" } else { "full" })
      stage = $(if ($SourceMode -eq "HostedReadOnly") { "actual_hosted_export" } elseif ($DbOnlyPartial) { "db_only_partial_capture" } else { "real_local_db_capture" })
      hostedBackupCreated = ($SourceMode -eq "HostedReadOnly")
      recordedAtUtc = (Get-Date).ToUniversalTime().ToString("o")
      elapsedMs = $capSw.ElapsedMilliseconds
      migrationCount = $migCount
      migrationHead = $migHead
      defaultAclFiltered = $defSkipped
      objectAclKept = $objAclKept
      bucketsCount = $bucketRows.Count
      storageObjects = $totalObjects
      storageBytes = $totalBytes
      storagePages = $totalPages
      emptyProjectSnapshot = ($totalObjects -eq 0)
      listedComplete = $storageComplete
      dbCaptureStatus = "PASS"
      storageCaptureStatus = $(if ($DbOnlyPartial) { "SKIPPED_PARTIAL" } elseif ($totalObjects -eq 0) { "PASS_EMPTY_SOURCE" } else { "PASS" })
      excludedData = @("auth.users_passwords_and_totp_mfa", "storage.objects_rls_policies", "cloudflare_worker_secrets_and_env", "supabase_extensions_and_migrations_history")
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
  Lock-PrivateTempDir -DirPath $tempRoot
  try {
    $decTar = Join-Path $tempRoot "bundle.tar.gz"
    $res = Invoke-GpgFd0 -GpgExe $gpgExe -GpgArgs @("--decrypt", "-o", $decTar, $ArchivePath) -Passphrase $pass
    if ($res.ExitCode -ne 0) { throw "VERIFY_FAIL: Decryption failed (corrupt archive or wrong passphrase)." }
    $unpack = Join-Path $tempRoot "unpacked"
    New-Item -ItemType Directory -Force $unpack | Out-Null
    & tar -xzf $decTar -C $unpack
    if ($LASTEXITCODE -ne 0) { throw "VERIFY_FAIL: Archive extraction failed." }
    $v = Verify-BundleDirectory -BundleDir $unpack -AllowPartial:([bool]$DbOnlyPartial)
    Write-Output "VERIFY_ARCHIVE_PASS archiveKind=$($v.ArchiveKind) filesChecked=$($v.FilesChecked) objectAclKept=$($v.ObjectAclKept) storageObjects=$($v.StorageObjectsVerified) storageBytes=$($v.StorageBytesVerified) listedComplete=$($v.ListedComplete)"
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
  Lock-PrivateTempDir -DirPath $tempRoot
  $restSw = [System.Diagnostics.Stopwatch]::StartNew()
  try {
    $decTar = Join-Path $tempRoot "bundle.tar.gz"
    $res = Invoke-GpgFd0 -GpgExe $gpgExe -GpgArgs @("--decrypt", "-o", $decTar, $ArchivePath) -Passphrase $pass
    if ($res.ExitCode -ne 0) { throw "RESTORE_FAIL: Decryption failed." }
    $unpack = Join-Path $tempRoot "unpacked"
    New-Item -ItemType Directory -Force $unpack | Out-Null
    & tar -xzf $decTar -C $unpack
    if ($LASTEXITCODE -ne 0) { throw "RESTORE_FAIL: Archive extraction failed." }
    $v = Verify-BundleDirectory -BundleDir $unpack -AllowPartial:([bool]$DbOnlyPartialRestore)

    # Full restore strictly requires an INDEPENDENT, initially EMPTY loopback Storage destination!
    $destOrigin = ""
    $tKey = ""
    if (-not $DbOnlyPartialRestore) {
      if (-not $TargetStorageUrl -or -not $TargetStorageKeyEnvVar) {
        throw "STORAGE_CONFIG_REQUIRED: Full IsolatedRestore requires -TargetStorageUrl and -TargetStorageKeyEnvVar (or pass -DbOnlyPartialRestore explicitly)."
      }
      $destOrigin = Get-NormalizedOrigin -Url $TargetStorageUrl -Label "TargetStorageUrl"
      if ($destOrigin -notmatch '^https?://(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$') {
        throw "HOSTED_RESTORE_REFUSED: TargetStorageUrl must be loopback."
      }
      $srcCanon = Get-CanonicalOriginKey -OriginUrl $v.SourceStorageOrigin
      $dstCanon = Get-CanonicalOriginKey -OriginUrl $destOrigin
      if ($srcCanon -and $dstCanon -eq $srcCanon) {
        throw "SAME_STORAGE_ORIGIN_REFUSED: TargetStorageUrl '$destOrigin' resolves to the same origin as captured source '$($v.SourceStorageOrigin)'! Use an independent empty disposable Storage target."
      }
      $tKey = [Environment]::GetEnvironmentVariable($TargetStorageKeyEnvVar)
      if (-not $tKey) { throw "ABORT: Env var '$TargetStorageKeyEnvVar' is empty." }
    }

    $env:PGHOST = $TargetDbHost; $env:PGPORT = [string]$TargetDbPort; $env:PGDATABASE = $TargetDbName; $env:PGUSER = $TargetDbUser
    $dstDbIdentity = "$(Get-CanonicalHostKey -DbHost $TargetDbHost):$TargetDbPort/$TargetDbName"
    if ($v.SourceDbHostPortName -and $dstDbIdentity -eq $v.SourceDbHostPortName) {
      throw "SAME_DB_INSTANCE_REFUSED: Target database '$dstDbIdentity' matches captured source database!"
    }
    if ($v.SourceDbClusterId) {
      $dstSys = ""
      try {
        $dstSys = ((@(& $pgTools["psql"].Path --no-password -t -A -c "SELECT system_identifier::text FROM pg_control_system();" 2>$null) -join "").Trim())
      } catch { $dstSys = "" }
      if ($LASTEXITCODE -eq 0 -and $dstSys -and $dstSys -eq $v.SourceDbClusterId) {
        throw "SAME_DB_INSTANCE_REFUSED: Target Postgres cluster system_identifier matches captured source cluster!"
      }
    }
    # Verify target database is genuinely EMPTY across BOTH public & app_private schemas!
    $tblCnt = (@(& $pgTools["psql"].Path --no-password -t -A -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_tables WHERE schemaname IN ('public', 'app_private');" 2>&1) -join "").Trim()
    if ($LASTEXITCODE -ne 0 -or $tblCnt -ne "0") {
      throw "NON_EMPTY_TARGET_REFUSED: Expected 0 public/app_private tables in '$TargetDbName', found '$tblCnt'."
    }

    # Verify destination Storage is empty BEFORE writing DB or files!
    $storageRestored = 0
    $storageBytesRestored = 0L
    $bucketsRecreated = 0
    $privateAnonDenied = 0
    if (-not $DbOnlyPartialRestore) {
      $headers = @{ "Authorization" = "Bearer $tKey"; "apikey" = $tKey }
      $existingBuckets = @(Invoke-JsonArray -Method Get -Uri "$TargetStorageUrl/storage/v1/bucket" -Headers $headers -TimeoutSec 30)
      $existingMap = @{}
      foreach ($eb in $existingBuckets) {
        $ebName = [string]$eb.name
        $existingMap[$ebName] = [bool]$eb.public
        $ebObjs = Get-AllBucketObjectsPaginated -BaseUrl $TargetStorageUrl -ApiKey $tKey -BucketName $ebName -PageSize 100
        if (@($ebObjs.Objects).Count -gt 0) {
          throw "NON_EMPTY_STORAGE_REFUSED: Destination bucket '$ebName' already contains $(@($ebObjs.Objects).Count) object(s)."
        }
      }

      # Recreate bucket configuration (including empty buckets & privacy flag) from archive!
      foreach ($b in @($v.Buckets)) {
        $bName = [string]$b.name
        $bPub = [bool]$b.public
        if ($existingMap.ContainsKey($bName)) {
          if ($existingMap[$bName] -ne $bPub) {
            throw "STORAGE_BUCKET_MISMATCH: Existing destination bucket '$bName' public=$($existingMap[$bName]) != archive public=$bPub."
          }
        } else {
          $bCfg = @{ id = $bName; name = $bName; public = $bPub }
          if ($b.PSObject.Properties['fileSizeLimit'] -and $null -ne $b.fileSizeLimit) { $bCfg['file_size_limit'] = [long]$b.fileSizeLimit }
          if ($b.PSObject.Properties['allowedMimeTypes'] -and $null -ne $b.allowedMimeTypes -and @($b.allowedMimeTypes).Count -gt 0) { $bCfg['allowed_mime_types'] = @($b.allowedMimeTypes) }
          $bBody = ($bCfg | ConvertTo-Json -Compress)
          $cHeaders = @{ "Authorization" = "Bearer $tKey"; "apikey" = $tKey; "Content-Type" = "application/json" }
          Invoke-WebRequest -Method Post -Uri "$TargetStorageUrl/storage/v1/bucket" -Headers $cHeaders -Body $bBody -TimeoutSec 30 | Out-Null
          $bucketsRecreated++
        }
      }
    }

    $rlFile = Join-Path $unpack "restore.list"
    $dpFile = Join-Path $unpack "app.dump"
    & $pgTools["pg_restore"].Path --no-password --dbname=$TargetDbName --no-owner --exit-on-error "--use-list=$rlFile" $dpFile
    if ($LASTEXITCODE -ne 0) { throw "RESTORE_FAIL: pg_restore exited with code $LASTEXITCODE." }

    $auditSql = Join-Path $RepoRoot "tools" "backup" "skp-effective-grants-check.sql"
    & $pgTools["psql"].Path --no-password -v ON_ERROR_STOP=1 -f $auditSql
    if ($LASTEXITCODE -ne 0) { throw "RESTORE_FAIL: Effective grants audit failed!" }

    # Strict insert-only Storage restore (NO x-upsert!) + full downloaded byte & SHA-256 verification + private anon denial!
    if (-not $DbOnlyPartialRestore) {
      $upHeaders = @{ "Authorization" = "Bearer $tKey"; "apikey" = $tKey }
      $pubMap = @{}
      $mimeMap = @{}
      foreach ($b in @($v.Buckets)) {
        $pubMap[[string]$b.name] = [bool]$b.public
        foreach ($bo in @(if ($b.PSObject.Properties['objects'] -and $null -ne $b.objects) { $b.objects })) {
          if ($bo.PSObject.Properties['contentType'] -and $bo.contentType) {
            $mimeMap["$($b.name)/$($bo.path)"] = [string]$bo.contentType
          }
        }
      }
      foreach ($line in (Get-Content -Path (Join-Path $unpack "storage-SHA256SUMS.txt") -Encoding UTF8)) {
        if (-not $line.Trim()) { continue }
        $parts = $line -split '\s+', 2
        $expSha = $parts[0].ToLower(); $rel = $parts[1].Trim()
        $bucket, $objKey = $rel -split '/', 2
        $srcFile = Join-Path $unpack (("storage/" + $rel).Replace('/', [System.IO.Path]::DirectorySeparatorChar))
        $escObjKey = (($objKey -split '/' | ForEach-Object { [uri]::EscapeDataString($_) }) -join '/')
        $escBucket = [uri]::EscapeDataString($bucket)
        $ext = [System.IO.Path]::GetExtension($objKey).ToLower()
        $fallbackMime = switch ($ext) { ".pdf" { "application/pdf" } ".png" { "image/png" } ".jpg" { "image/jpeg" } ".jpeg" { "image/jpeg" } ".webp" { "image/webp" } ".txt" { "text/plain" } default { "application/octet-stream" } }
        $mime = if ($mimeMap.ContainsKey($rel)) { $mimeMap[$rel] } else { $fallbackMime }
        Invoke-WebRequest -Method Post -Uri "$TargetStorageUrl/storage/v1/object/$escBucket/$escObjKey" -Headers $upHeaders -InFile $srcFile -ContentType $mime -TimeoutSec 30 | Out-Null
        $chkFile = Join-Path $tempRoot "dl-check.bin"
        Invoke-WebRequest -Method Get -Uri "$TargetStorageUrl/storage/v1/object/authenticated/$escBucket/$escObjKey" -Headers $upHeaders -OutFile $chkFile -TimeoutSec 30 | Out-Null
        $dlSize = (Get-Item $chkFile).Length
        if ((Get-Sha256Hex $chkFile) -ne $expSha -or $dlSize -ne (Get-Item $srcFile).Length) {
          throw "RESTORE_FAIL: Restored Storage byte/SHA mismatch on '$rel'!"
        }
        if ($pubMap.ContainsKey($bucket) -and -not $pubMap[$bucket]) {
          $anonStatus = 0
          try {
            $anonRes = Invoke-WebRequest -Method Get -Uri "$TargetStorageUrl/storage/v1/object/public/$escBucket/$escObjKey" -TimeoutSec 15 -SkipHttpErrorCheck
            $anonStatus = [int]$anonRes.StatusCode
          } catch { $anonStatus = 400 }
          if ($anonStatus -eq 200) { throw "SECURITY_FAIL: Private bucket object '$rel' readable anonymously on destination!" }
          $privateAnonDenied++
        }
        $storageBytesRestored += $dlSize
        $storageRestored++
      }
      if ($storageRestored -ne $v.StorageObjectsVerified -or $storageBytesRestored -ne $v.StorageBytesVerified) {
        throw "RESTORE_FAIL: Restored Storage inventory mismatch (count=$storageRestored/$($v.StorageObjectsVerified) bytes=$storageBytesRestored/$($v.StorageBytesVerified))."
      }
    }

    $restSw.Stop()
    Write-ReceiptIfRequested @{
      mode = "IsolatedRestore"
      stage = $(if ($DbOnlyPartialRestore) { "db_only_partial_restore" } else { "independent_local_db_and_storage_restore" })
      fullRecoveryVerified = (-not $DbOnlyPartialRestore)
      independentStorageVerified = (-not $DbOnlyPartialRestore)
      storageObjectsRoundTripped = ($storageRestored -gt 0)
      emptyProjectSnapshot = ($v.StorageObjectsVerified -eq 0)
      dbRestoreStatus = "PASS"
      storageVerifyStatus = $(if ($DbOnlyPartialRestore) { "SKIPPED_PARTIAL" } elseif ($v.StorageObjectsVerified -eq 0) { "PASS_EMPTY_SOURCE" } else { "PASS" })
      identityContinuityRequired = $true
      excludedData = @("auth.users_passwords_and_totp_mfa", "storage.objects_rls_policies", "cloudflare_worker_secrets_and_env", "supabase_extensions_and_migrations_history")
      hostedBackupRestored = $false
      recordedAtUtc = (Get-Date).ToUniversalTime().ToString("o")
      elapsedMs = $restSw.ElapsedMilliseconds
      targetClass = "disposable_loopback"
      filesVerified = $v.FilesChecked
      objectAclKept = $v.ObjectAclKept
      bucketsRecreated = $bucketsRecreated
      storageObjectsRestored = $storageRestored
      storageBytesRestored = $storageBytesRestored
      privateAnonDeniedChecks = $privateAnonDenied
      grantsAudit = "PASS"
      status = "PASS"
    }
    exit 0
  } finally {
    if (Test-Path $tempRoot) { Remove-Item -Recurse -Force $tempRoot }
    Remove-Item Env:\PGHOST, Env:\PGPORT, Env:\PGDATABASE, Env:\PGUSER -ErrorAction SilentlyContinue
  }
}
