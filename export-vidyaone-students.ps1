# ============================================================
# VIDYAOne Student Data Export Script
# Run this on the PC where VIDYAOne is installed
# It exports students to CSV which you can then import into SKP Suite
# ============================================================

param(
    [string]$ServerInstance = "(LocalDB)\v11.0",
    [string]$Database = "VIDYACOMM",
    [string]$OutputFile = ""
)

if ([string]::IsNullOrWhiteSpace($OutputFile)) {
    $desktop = [Environment]::GetFolderPath('Desktop')
    if ([string]::IsNullOrWhiteSpace($desktop)) {
        throw "Could not resolve Desktop folder. Pass -OutputFile explicitly."
    }
    $OutputFile = Join-Path $desktop "vidyaone_students_export.csv"
}

Write-Host "===== VIDYAOne Student Export Tool =====" -ForegroundColor Cyan
Write-Host "Connecting to: $ServerInstance / $Database"
Write-Host "Output CSV: $OutputFile"

# Try to find the active session database
$sessionQuery = "SELECT TOP 1 'VIDYA_SESS_'+Sess_Name AS SessionDB FROM VIDYACOMM.dbo.Tb_SessionYear WHERE Sess_Active=1"

try {
    $conn = New-Object System.Data.SqlClient.SqlConnection(
        "Server=$ServerInstance;Database=$Database;Integrated Security=True;Connect Timeout=15"
    )
    $conn.Open()
    Write-Host "Connected to SQL Server!" -ForegroundColor Green

    # Get active session
    $cmd = $conn.CreateCommand()
    $cmd.CommandText = $sessionQuery
    $sessionDB = $cmd.ExecuteScalar()
    Write-Host "Active Session DB: $sessionDB" -ForegroundColor Yellow

    # Main student export query
    $query = @"
SELECT
    A.St_RegNo       AS AdmissionNo,
    A.St_SrNo        AS SrNo,
    A.St_Name        AS StudentName,
    A.St_Fname       AS FatherName,
    A.St_Mname       AS MotherName,
    CONVERT(VARCHAR,A.St_DOB,23) AS DateOfBirth,
    A.St_Sex         AS Gender,
    A.St_Mobile      AS Mobile,
    A.St_Email       AS Email,
    A.St_Address     AS Address,
    A.St_City        AS City,
    A.St_State       AS State,
    A.St_Pincode     AS Pincode,
    A.St_Caste       AS Category,
    A.St_Religion    AS Religion,
    A.St_Aadhar      AS AadharNo,
    C.Cl_Name        AS ClassName,
    E.Se_Name        AS Section,
    CONVERT(VARCHAR,A.St_RegDate,23) AS AdmissionDate
FROM
    VIDYACOMM.dbo.Tb_St_Info AS A
    LEFT JOIN $sessionDB.dbo.Tb_St_Class AS B ON (A.St_RegNo = B.St_Regno)
    LEFT JOIN VIDYACOMM.dbo.Tb_Class AS C ON (B.Cl_Id = C.Cl_Id)
    LEFT JOIN VIDYACOMM.dbo.Tb_Section AS E ON (B.Se_Id = E.Se_Id)
WHERE
    A.St_Active = 1
    AND A.St_Enable = 1
    AND B.Scl_Active = 1
ORDER BY C.Cl_Name, E.Se_Name, A.St_Name
"@

    $cmd2 = $conn.CreateCommand()
    $cmd2.CommandText = $query
    $reader = $cmd2.ExecuteReader()

    $students = @()
    while ($reader.Read()) {
        $students += [PSCustomObject]@{
            AdmissionNo   = $reader["AdmissionNo"]
            SrNo          = $reader["SrNo"]
            StudentName   = $reader["StudentName"]
            FatherName    = $reader["FatherName"]
            MotherName    = $reader["MotherName"]
            DateOfBirth   = $reader["DateOfBirth"]
            Gender        = $reader["Gender"]
            Mobile        = $reader["Mobile"]
            Email         = $reader["Email"]
            Address       = $reader["Address"]
            City          = $reader["City"]
            State         = $reader["State"]
            Pincode       = $reader["Pincode"]
            Category      = $reader["Category"]
            Religion      = $reader["Religion"]
            AadharNo      = $reader["AadharNo"]
            ClassName     = $reader["ClassName"]
            Section       = $reader["Section"]
            AdmissionDate = $reader["AdmissionDate"]
        }
    }
    $reader.Close()
    $conn.Close()

    $students | Export-Csv -Path $OutputFile -NoTypeInformation -Encoding UTF8
    Write-Host ""
    Write-Host "SUCCESS! Exported $($students.Count) students." -ForegroundColor Green
    Write-Host "File saved to: $OutputFile" -ForegroundColor Green
    Write-Host ""
    Write-Host "Next step: Upload this CSV file at http://localhost:3001/dashboard/import" -ForegroundColor Cyan

} catch {
    Write-Host ""
    Write-Host "ERROR: $_" -ForegroundColor Red
    Write-Host ""
    Write-Host "If VIDYAOne is installed on a different PC, run this script on that PC." -ForegroundColor Yellow
    Write-Host "Or manually export students from VIDYAOne > Reports > Student List > Export to Excel" -ForegroundColor Yellow
    Write-Host "Then save as CSV and upload at http://localhost:3001/dashboard/import" -ForegroundColor Yellow
}

Write-Host ""
Read-Host "Press Enter to close"
