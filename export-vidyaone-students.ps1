# ============================================================
# VIDYAOne Student Data Export Script (Hardened Phase 2)
# Run ONLY on the school PC where VIDYAOne LocalDB is installed.
# Read-only access; excludes Category, Religion, and Aadhaar by default.
# ============================================================

param(
    [string]$ServerInstance = "(LocalDB)\v11.0",
    [string]$Database = "VIDYACOMM",
    [string]$OutputFile = "",
    [switch]$IncludeSensitiveOptIn,
    [switch]$NonInteractive
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($OutputFile)) {
    throw "Pass an explicit restricted -OutputFile path outside Git and web roots (e.g. C:\SKP-Restricted\vidyaone_export.csv)."
}

$resolvedOut = [System.IO.Path]::GetFullPath($OutputFile)
if ($resolvedOut -match '(\.git|public|frontend|student-fee-app)') {
    throw "Refusing to write student export inside a repository or web directory: $resolvedOut"
}

Write-Host "===== VIDYAOne Read-Only Student Export (SKP School OS 2.0) =====" -ForegroundColor Cyan
Write-Host "Source: $ServerInstance / $Database (ApplicationIntent=ReadOnly)"
Write-Host "Sensitive cols (Category/Religion/Aadhaar): $(if ($IncludeSensitiveOptIn) { 'OPT-IN INCLUDED' } else { 'EXCLUDED (default)' })"

$connStr = "Server=$ServerInstance;Database=$Database;Integrated Security=True;ApplicationIntent=ReadOnly;Connect Timeout=15"
$conn = $null

try {
    $conn = New-Object System.Data.SqlClient.SqlConnection($connStr)
    $conn.Open()

    # Resolve active session unambiguously — STOP on zero or multiple active sessions!
    $sessCmd = $conn.CreateCommand()
    $sessCmd.CommandText = "SELECT 'VIDYA_SESS_' + Sess_Name AS SessionDB FROM VIDYACOMM.dbo.Tb_SessionYear WHERE Sess_Active = 1"
    $sessReader = $sessCmd.ExecuteReader()
    $sessions = @()
    while ($sessReader.Read()) {
        $sessions += [string]$sessReader["SessionDB"]
    }
    $sessReader.Close()

    if ($sessions.Count -ne 1) {
        throw "Expected exactly 1 active session in Tb_SessionYear, found $($sessions.Count). Refusing to guess."
    }
    $sessionDB = $sessions[0]
    if ($sessionDB -notmatch '^VIDYA_SESS_[A-Za-z0-9_]+$') {
        throw "Unexpected session database identifier format: $sessionDB"
    }

    # Verify DB exists in sys.databases before interpolating identifier
    $chkCmd = $conn.CreateCommand()
    $chkCmd.CommandText = "SELECT COUNT(*) FROM sys.databases WHERE name = @dbName"
    [void]$chkCmd.Parameters.AddWithValue("@dbName", $sessionDB)
    $exists = [int]$chkCmd.ExecuteScalar()
    if ($exists -ne 1) {
        throw "Active session database '$sessionDB' does not exist in sys.databases."
    }

    # Source baseline count for join-multiplication detection
    $cntCmd = $conn.CreateCommand()
    $cntCmd.CommandText = "SELECT COUNT(*) FROM VIDYACOMM.dbo.Tb_St_Info WHERE St_Active = 1 AND St_Enable = 1"
    $sourceActiveCount = [int]$cntCmd.ExecuteScalar()

    $sensitiveSelect = if ($IncludeSensitiveOptIn) {
        "    A.St_Caste AS Category,`n    A.St_Religion AS Religion,`n    A.St_Aadhar AS AadharNo,"
    } else {
        ""
    }

    $query = @"
SELECT
    A.St_RegNo       AS AdmissionNo,
    A.St_SrNo        AS SrNo,
    A.St_Name        AS StudentName,
    A.St_Fname       AS FatherName,
    A.St_Mname       AS MotherName,
    CONVERT(VARCHAR, A.St_DOB, 23) AS DateOfBirth,
    A.St_Sex         AS Gender,
    A.St_Mobile      AS Mobile,
    A.St_Email       AS Email,
    A.St_Address     AS Address,
    A.St_City        AS City,
    A.St_State       AS State,
    A.St_Pincode     AS Pincode,
$sensitiveSelect
    C.Cl_Name        AS ClassName,
    E.Se_Name        AS Section,
    CONVERT(VARCHAR, A.St_RegDate, 23) AS AdmissionDate
FROM
    VIDYACOMM.dbo.Tb_St_Info AS A
    LEFT JOIN [$sessionDB].dbo.Tb_St_Class AS B ON (A.St_RegNo = B.St_Regno AND B.Scl_Active = 1)
    LEFT JOIN VIDYACOMM.dbo.Tb_Class AS C ON (B.Cl_Id = C.Cl_Id)
    LEFT JOIN VIDYACOMM.dbo.Tb_Section AS E ON (B.Se_Id = E.Se_Id)
WHERE
    A.St_Active = 1
    AND A.St_Enable = 1
ORDER BY C.Cl_Name, E.Se_Name, A.St_Name
"@

    $cmd2 = $conn.CreateCommand()
    $cmd2.CommandText = $query
    $reader = $cmd2.ExecuteReader()

    $students = @()
    $missingSection = 0
    while ($reader.Read()) {
        $sec = [string]$reader["Section"]
        if ([string]::IsNullOrWhiteSpace($sec)) { $missingSection++ }
        $row = [ordered]@{
            AdmissionNo   = [string]$reader["AdmissionNo"]
            SrNo          = [string]$reader["SrNo"]
            StudentName   = [string]$reader["StudentName"]
            FatherName    = [string]$reader["FatherName"]
            MotherName    = [string]$reader["MotherName"]
            DateOfBirth   = [string]$reader["DateOfBirth"]
            Gender        = [string]$reader["Gender"]
            Mobile        = [string]$reader["Mobile"]
            Email         = [string]$reader["Email"]
            Address       = [string]$reader["Address"]
            City          = [string]$reader["City"]
            State         = [string]$reader["State"]
            Pincode       = [string]$reader["Pincode"]
            ClassName     = [string]$reader["ClassName"]
            Section       = $sec
            AdmissionDate = [string]$reader["AdmissionDate"]
        }
        if ($IncludeSensitiveOptIn) {
            $row["Category"] = [string]$reader["Category"]
            $row["Religion"] = [string]$reader["Religion"]
            $row["AadharNo"] = [string]$reader["AadharNo"]
        }
        $students += [PSCustomObject]$row
    }
    $reader.Close()
    $conn.Close()

    if ($students.Count -gt $sourceActiveCount) {
        Write-Warning "JOIN_MULTIPLICATION_DETECTED: exported=$($students.Count) > active_master=$sourceActiveCount. Review duplicate Tb_St_Class rows!"
    }
    if ($missingSection -gt 0) {
        Write-Warning "MISSING_SECTIONS: $missingSection active student row(s) have blank Section (will quarantine as REJECT — never defaulted to A)."
    }

    $outDir = Split-Path -Parent $resolvedOut
    if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir -Force | Out-Null }
    $students | Export-Csv -Path $resolvedOut -NoTypeInformation -Encoding UTF8

    $hash = (Get-FileHash -Path $resolvedOut -Algorithm SHA256).Hash.ToLowerInvariant()
    Write-Host "EXPORTED_ROWS=$($students.Count) SOURCE_ACTIVE=$sourceActiveCount MISSING_SECTIONS=$missingSection SHA256=$hash" -ForegroundColor Green
    Write-Host "NOTE: This active-student extract covers neither historical sessions nor the fee ledger." -ForegroundColor Yellow
} catch {
    if ($conn -and $conn.State -eq 'Open') { $conn.Close() }
    Write-Error $_
    exit 1
}

if (-not $NonInteractive) {
    Read-Host "Press Enter to close"
}
