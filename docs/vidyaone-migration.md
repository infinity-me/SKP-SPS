# VIDYAOne Data Migration Guide

Prior to the web platform, student records were maintained in **VIDYAOne**, a Windows desktop school management application (`VIDYAOne/`, gitignored in this repo) backed by **Microsoft SQL Server LocalDB (`(LocalDB)\v11.0`)**.

This repository includes a two-part migration workflow:
1. **Extraction Script:** [`export-vidyaone-students.ps1`](../export-vidyaone-students.ps1)
2. **Backend CSV Importer:** `POST /api/import/students` and `GET /api/import/template` in [`backend/server.js`](../backend/server.js) + UI wizard at `student-fee-app/app/dashboard/import/page.tsx`.

## Step 1: Exporting from VIDYAOne (`export-vidyaone-students.ps1`)

Run on the Windows PC where VIDYAOne is installed (via PowerShell).

### How It Works
1. Connects to `(LocalDB)\v11.0`, database `VIDYACOMM`, using **`System.Data.SqlClient.SqlConnection`** with Windows Integrated Security (`Connect Timeout=15`). *(Note: uses native ADO.NET `SqlClient`, not ODBC.)*
2. Discovers the active academic session database dynamically:
   ```sql
   SELECT TOP 1 'VIDYA_SESS_' + Sess_Name AS SessionDB
   FROM VIDYACOMM.dbo.Tb_SessionYear
   WHERE Sess_Active = 1
   ```
3. Joins active student master rows (`Tb_St_Info`) with the session class mapping (`Tb_St_Class`), class names (`Tb_Class`), and sections (`Tb_Section`):
   - Filters: `A.St_Active = 1 AND A.St_Enable = 1 AND B.Scl_Active = 1`
   - Outputs 19 columns: `AdmissionNo`, `SrNo`, `StudentName`, `FatherName`, `MotherName`, `DateOfBirth`, `Gender`, `Mobile`, `Email`, `Address`, `City`, `State`, `Pincode`, `Category`, `Religion`, `AadharNo`, `ClassName`, `Section`, `AdmissionDate`.
4. Exports to UTF-8 CSV (`Export-Csv -NoTypeInformation -Encoding UTF8`).

> **Script Quirk:** Line 9 sets `$OutputFile = "$env:DESKTOP\vidyaone_students_export.csv"`. On standard Windows setups, `$env:DESKTOP` is undefined (producing `\vidyaone_students_export.csv` at the drive root). Use `[Environment]::GetFolderPath('Desktop')` instead if running the script.

### Manual Fallback Export
If VIDYAOne is on a machine where the script cannot connect, export directly via VIDYAOne's UI:
1. **VIDYAOne → Reports → Student List**
2. Select all classes → **Export → Excel**
3. Save as `.csv` (UTF-8)

## Step 2: Backend CSV Ingestion (`POST /api/import/students`)

Requires `auth` + `requireRole('admin')`. Accepts multipart field `file` up to **10 MB**.

### Processing Pipeline
1. Reads file buffer as UTF-8 and **strips leading BOM** (`.replace(/^\uFEFF/, '')`).
2. Parses using **`csv-parse/sync`** (`columns: true, skip_empty_lines: true, trim: true`).
3. Resolves flexible column header aliases case-insensitively via **`COL_MAP`**:

| Target Field | Accepted CSV Header Aliases |
| :--- | :--- |
| `name` (required) | `StudentName`, `Student Name`, `NAME`, `Name`, `STUDENT_NAME`, `st_name`, `Full Name` |
| `admissionNo` | `AdmissionNo`, `Admission No`, `REGNO`, `St_RegNo`, `Adm No`, `ADMNO`, `Registration No` |
| `class` | `ClassName`, `Class`, `CLASS`, `Cl_Name`, `CLASSNAME`, `Class Name` |
| `section` | `Section`, `SECTION`, `Se_Name`, `SEC` |
| `fatherName` | `FatherName`, `Father Name`, `FATHER`, `St_Fname`, `Father's Name` |
| `motherName` | `MotherName`, `Mother Name`, `MOTHER`, `St_Mname` |
| `dob` | `DateOfBirth`, `DOB`, `Date of Birth`, `St_DOB`, `DATEOFBIRTH` |
| `gender` | `Gender`, `GENDER`, `Sex`, `St_Sex`, `SEX` |
| `mobile` | `Mobile`, `MOBILE`, `Phone`, `St_Mobile`, `Contact` |
| `email` | `Email`, `EMAIL`, `St_Email` |
| `address` | `Address`, `ADDRESS`, `St_Address` |
| `city` | `City`, `CITY`, `St_City` |
| `parentMobile` | `ParentMobile`, `Parent Mobile`, `Guardian Mobile` |
| `category` | `Category`, `CATEGORY`, `Caste`, `St_Caste` |
| `religion` | `Religion`, `RELIGION`, `St_Religion` |
| `admissionDate` | `AdmissionDate`, `Admission Date`, `St_RegDate`, `ADMDATE` |

4. **Class Normalization (`mapClass`)**: Maps Roman numerals (`I`–`XII`), digits (`1`–`12`), and `"CLASS X"` variants to canonical `"Class I"`–`"Class XII"`. Preserves unrecognized labels (e.g., `Nursery`, `LKG`, `UKG`) as trimmed text, defaulting blank values to `'Class I'`.
5. **Section Normalization**: Strips `"Section "`, uppercases, takes the first character (default `'A'`).
6. **Deduplication & Account Creation**:
   - Checks `prisma.student.findUnique({ where: { admissionNo } })`; existing rows increment `skipped`.
   - Creates a `User` (`role: 'student'`) using CSV `email` or fallback `<admissionNo>@skpsainik.edu.in` (lowercased, spaces removed) and hashes a default password.
   - Creates the `Student` profile linked to `user.id`.
   - Returns `{ success: true, message, imported, skipped, errors }` (up to 20 sample error strings).

## Known Migration Issues (Must Fix Before Production Run)

These bugs were identified directly in the current code (also tracked in [Known Issues & Roadmap](known-issues-and-roadmap.md)):

1. **Prisma schema mismatch in `POST /api/import/students`:** Calls `prisma.student.create()` with `parentPhone`, `gender`, `category`, and `religion`, **none of which exist** on the `Student` model in `backend/prisma/schema.prisma` (the schema uses `phone`, and lacks `gender`, `category`, `religion`). This will throw a Prisma validation error on every row until either the fields are added to `schema.prisma` or the import handler maps `phone` and drops/stores the extra fields.
2. **Operator precedence bug (line 2173):** `mobile || cols.parentMobile ? row[cols.parentMobile]?.trim() : ''` evaluates truthiness of `mobile || cols.parentMobile` and then reads `row[cols.parentMobile]`, losing `mobile` when `cols.parentMobile` is null.
3. **Frontend double-`/api` URL (`student-fee-app/app/dashboard/import/page.tsx`):** Builds `${API}/api/import/students` when `NEXT_PUBLIC_API_URL` is `http://localhost:5000/api`, yielding `/api/api/import/students` (`404`).
4. **PowerShell `$env:DESKTOP` bug (`export-vidyaone-students.ps1`):** Should use `[Environment]::GetFolderPath('Desktop')`.
5. **Default password mismatch:** CSV import uses `Student@123` (`@skpsainik.edu.in`), whereas manual `POST /api/students` uses `student123` (`student_<adm>@skpschool.com`).
6. **Sample CSV template uses placeholder city `"Indore"`** (`GET /api/import/template`).
7. **Error handler ordering:** `/api/import/students` is declared after the global Express error middleware in `server.js`.
