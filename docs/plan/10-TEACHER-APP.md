# 10 · Teacher workspace and Staff app

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [03-SECURITY](03-SECURITY.md) · [04-DESIGN-SYSTEM](04-DESIGN-SYSTEM.md) · [12-STAFF-PORTALS](12-STAFF-PORTALS.md) · [14-ACADEMICS](14-ACADEMICS.md) · [19-TESTING](19-TESTING.md)

Use /teacher for web and apps/staff-mobile for assigned mobile tasks. Share a Staff installation with authorised employees. The current teacher identity comes from membership and assignments. Remove static greeting, sample charts, unrestricted roster fetches and simulated attendance.

| Route | Required actions |
|---|---|
| /teacher | Next class, pending registers, reviews, substitutions, urgent notices |
| /teacher/schedule | Day/week, room, replacement, lesson plan |
| /teacher/students | Filter assigned section, permitted pupil summary, correction request |
| /teacher/attendance | Select scheduled session, mark, draft, review, finalise and correct |
| /teacher/learning | Reuse lesson templates, assign, review files and publish feedback |
| /teacher/results | Subject grid, import preview, missing marks list, save and submit |
| /teacher/analytics | Coverage, missing work and topic gaps with denominator |
| /teacher/notice | Class communication, PTM slots, approved templates and reply hours |
| /teacher/self | Leave, substitute status and own payslips |

For bulk entry offer keyboard navigation and labelled status buttons. Distinguish untouched from absent. After a failed sync keep a local draft with original roster version and show unsent count. Require a human decision for conflicting edits. Never queue exam publication offline. Preview class recipients before sending. Limit substitute visibility to the delegated period.

Test two teachers editing a register, expired substitution, unsaved work, bad score import, teacher reassignment and denied access to another staff payslip.
