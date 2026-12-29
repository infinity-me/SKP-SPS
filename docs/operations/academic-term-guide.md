# SKP School OS 2.0 — Academic Year, Timetable, Exams & Term-End Guide

> **Plain-language guide for school administrators, academic coordinators, teachers, and principals.**
> Real student imports, live fee collections, and external WhatsApp/email sending remain disabled on staging until approved by the school owner.

## 1. Starting a New School Year (`/admin/academics`)

1. **Create the Academic Year** (e.g., `2026-27`) with start and end dates. Only one year is active at a time.
2. **Add Terms** (e.g., Term 1, Term 2). The system automatically blocks overlapping term dates inside the same school year.
3. **Add Classes, Sections & Subjects** matching the school register.
4. **Add Rooms & Period Grid** (classrooms, science/computer labs, assembly, period start/end times, breaks).
5. **Configure Academic Policies** (attendance rules, grading bands, pass marks). One staff member prepares a draft; a **different** authorised reviewer approves it.
6. **Assign Teachers** to each section and subject (with start dates and optional end dates for mid-year handovers).
7. **Build & Publish Timetable**:
   - Create a draft version.
   - Add fixed periods or click **Auto-fill Draft**. Clashes (same teacher, section, or room at the same period) are blocked automatically.
   - Click **Publish** only when zero clashes remain. Teachers, students, and linked parents see only the published version.

## 2. Daily Teacher Routine (`/teacher`)

- **Today / Schedule**: View assigned periods plus any published **substitute cover** assigned for the day.
- **Attendance** (`/teacher/attendance`): Mark every student as Present, Absent, Late, or Approved Leave. Blank rows are never auto-marked absent. Click **Finalise Register** when complete — linked parents with academic access receive a single in-app absence notice (even if clicked twice). Changes after finalisation require Coordinator/Principal correction with a written reason and remain permanently logged.
- **Learning** (`/teacher/learning`): Publish homework and practice quizzes. Student submissions are stored privately. Quiz answer keys remain hidden until the release time you choose.
- **Notices & PTM** (`/teacher/notice`): Post class notices, decide student leave requests, and open Parent-Teacher Meeting slots (each slot can only be booked once).

## 3. Examinations, Report Cards & Corrections (`/staff/exams`)

1. Create an approved **Grading Version** (only once approved by school leadership — never invent bands).
2. Create the **Examination**, link it to a term and grading version, and add subject **Papers / Components** (e.g., Internal `UT1` weight 40, Theory `TERM` weight 60).
3. Teachers enter marks in `/teacher/results` (or preview a marks CSV first; leading zeros in admission numbers are preserved and blank cells stay missing, never zero).
4. Coordinator/Principal moves the exam to **Locked**, verifies MFA, and clicks **Publish Reports**.
   - Every student gets an immutable **Revision 1** snapshot and private downloadable **A4 PDF** (supports English and Devanagari Hindi names).
5. **After Publication (Re-evaluation)**:
   - Never delete or overwrite Revision 1.
   - Record a re-evaluation request and approve **Reissue Corrected Report**. Revision 1 stays marked *Superseded*, while Revision 2 becomes current with its own PDF and recorded reason.

## 4. Combined Family Portal (`/student` & `/parent`)

- Students and parents share one clean five-tab interface: **Home, Academics, Tasks, Fees, Help** (English / Hindi toggle included).
- Accounts stay strictly separate: a parent sees only verified, non-revoked linked children and only the areas granted (`academic`, `finance`, `ptm`).
- Confidential grievances submitted in **Help** are visible only to the family opener and the Principal (or assigned handler) — internal staff notes never appear to families.

## 5. Year-End Transitions (`/staff/registry/transitions`)

1. Always run **Preview (Dry Run)** first to review exceptions.
2. Confirm decisions (**Promote**, **Retain**, **Transfer Out**, **Graduate**, **Withdraw**) with effective date and reason.
3. Verify MFA and run the batch. Re-running the same batch key creates **zero duplicates** and keeps every prior academic year's enrolment, attendance, and published report cards intact.

## 6. Pending Owner Configuration Before Live Use

- Official school attendance rules, late-policy rule, and approved-leave exclusion rule.
- Official grading bands, pass percentages, and rounding rules.
- Official school year & term dates, rooms, period timings, and class teacher assignments.
- Named staff accounts for `academic_coordinator`, `principal`, and `teacher` (general `admin` does not auto-receive exam publish or grievance handler authority).
