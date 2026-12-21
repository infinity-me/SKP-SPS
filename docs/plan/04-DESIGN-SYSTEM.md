# 04 · Design system and interaction rules

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [05-PUBLIC-WEBSITE](05-PUBLIC-WEBSITE.md) · [08-FAMILY-APP](08-FAMILY-APP.md) · [10-TEACHER-APP](10-TEACHER-APP.md) · [11-MANAGEMENT](11-MANAGEMENT.md) · [19-TESTING](19-TESTING.md)

## Visual direction

Preserve the approved school crest and brand. Pending confirmation, use navy #183451, white surfaces, #172B40 text and #F3F6FA background. Keep gold for decorative accents. Use a system sans stack with local Devanagari support. Set base text 16px, secondary labels 14px, headings 20/26/34px. Use a 4px spacing scale, 8–12px corners and restrained motion. Test final contrast. Avoid automatic carousels, fake counts, decorative chart clutter and multiple modal interruptions.

| Surface | Primary layout | First action |
|---|---|---|
| Public | News strip, compact nav, school imagery, admissions CTA | Apply or contact |
| Family | Visible subject header, today list, bottom navigation | Open most urgent relevant item |
| Teacher | Date, next class, unfinished registers | Open assigned class |
| Staff | Search, filter bar, paged table, detail view | Resume selected office task |
| Management | Exceptions and deadlines before trends | Review decision |
| CMS | Section tree, editable canvas and preview | Save draft |

## Component requirements

Maintain one web component catalogue for Button, Field, DateField, Money, Status, DataTable, Combobox, FileUpload, Dialog, Toast, Timeline, ApprovalPanel, ChildSwitcher and PrintHeader. Share tokens and translations with native clients. All interactive controls require visible focus, accessible names and non-colour status. Use 44px touch targets where practical. Support keyboard, reduced motion, screen reader announcements, zoom and wrapping Hindi text.

Below 768px use stacked forms and task cards, collapsing dense rosters to labelled rows. Between 768 and 1199px collapse navigation. Wider layouts use a persistent sidebar and readable content widths. Test 320, 390, 768 and 1440px plus 200% zoom. Keep critical submit controls clear of the mobile keyboard.

Every data screen has loading, empty with next action, denied, failed with retry, stale and success states. Preserve safe form drafts on validation errors. Confirm irreversible actions with the affected record and consequences. Disable repeat submissions while processing. Never display success before commit. A failed fetch must never appear as zero dues.

For A4 reports use repeatable headers, page numbers, deliberate breaks, no clipped rows, school settings and issue metadata. Test long names, Hindi, multiple pages and monochrome print. Use visible sample watermarks only for test data.
