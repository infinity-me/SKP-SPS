# VIDYAOne Read-Only Extraction Guide

## Script & Safety Guarantees

- **Location:** [`export-vidyaone-students.ps1`](../../export-vidyaone-students.ps1) (run ONLY on the Windows PC where VIDYAOne LocalDB is installed).
- **Read-only:** Uses `Integrated Security=True;ApplicationIntent=ReadOnly` (zero writes to `VIDYACOMM` or `VIDYA_SESS_*`).
- **Unambiguous active session:** Fails immediately if `Tb_SessionYear` has `0` or `>1` active sessions; validates DB name against `^VIDYA_SESS_[A-Za-z0-9_]+$` and `sys.databases`.
- **Join-multiplication check:** Compares exported row count against `Tb_St_Info` active master count and warns on duplicates or blank sections.
- **Privacy default:** `St_Caste` (`Category`), `St_Religion` (`Religion`), and `St_Aadhar` (`AadharNo`) are **EXCLUDED by default** (only emitted with explicit `-IncludeSensitiveOptIn`).
- **Output boundary:** Refuses paths inside `.git`, `public`, `frontend`, or `student-fee-app`.

## Exact Windows PowerShell Command

```powershell
.\export-vidyaone-students.ps1 `
  -ServerInstance "(LocalDB)\v11.0" `
  -Database "VIDYACOMM" `
  -OutputFile "C:\SKP-Restricted\vidyaone_students_2026-27.csv" `
  -NonInteractive
```

Record the printed `EXPORTED_ROWS`, `SOURCE_ACTIVE`, `MISSING_SECTIONS`, and `SHA256`.

## Known Coverage Gaps

This extract covers **active students only**. It does **NOT** establish historical academic sessions, withdrawn/transferred pupils, or the fee ledger. Obtain separate authorised school exports (or reconciled opening balances) before any real migration sign-off.
