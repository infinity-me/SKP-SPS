# 07 · School ERP and registry

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [02-DATABASE](02-DATABASE.md) · [05-PUBLIC-WEBSITE](05-PUBLIC-WEBSITE.md) · [12-STAFF-PORTALS](12-STAFF-PORTALS.md) · [13-FINANCE](13-FINANCE.md) · [14-ACADEMICS](14-ACADEMICS.md) · [17-MIGRATION](17-MIGRATION.md) · [19-TESTING](19-TESTING.md)

## Office home

Show current branch and session, role-specific queue, search by authorised identifiers, recent work, unresolved imports and scheduled reports. Split actions by department. Maintain one student record used by staff, finance and teaching. Use explicit section permissions on contact, guardian, documents, academic history, attendance, finance and transfer tabs.

| Workflow | Ordered operations | Required outcome |
|---|---|---|
| New enrolment | Select approved application, verify duplicates, allocate seat, assign roll, link guardians, queue activation | Repeat confirmation opens same record |
| Direct transfer in | Verify authority, prior school documents and session placement | Preserve external references |
| Correct student | Compare current version, record reason, review identity changes | Audit previous values under restricted access |
| Change section | End current placement, open next effective date, recompute future timetable | Existing register remains historical |
| Withdraw | Verify request, return assets, review dues, record exit, revoke future access appropriately | No silent debt removal or history deletion |
| Promote | Preview roster, validate exceptions, approve batch, create next enrolments | No duplicate fee bills or cross-year edits |
| Merge duplicates | Stage candidate pair, compare sources, independent review, reassign dependencies in transaction | Retain alias and reconciliation history |

Reports include admission register, class roster, attendance summary, withdrawals, missing documents and session totals. Authorise export separately, mask unnecessary fields, log actor and filters, expire downloads. Support A4, CSV and spreadsheet exports with formula protection. Test a long Hindi name, two pupils sharing a phone and a midyear transfer.
