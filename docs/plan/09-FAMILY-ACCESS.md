# 09 · Family app • identity, switching and privacy

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [02-DATABASE](02-DATABASE.md) · [03-SECURITY](03-SECURITY.md) · [08-FAMILY-APP](08-FAMILY-APP.md) · [16-COMMUNICATION](16-COMMUNICATION.md) · [19-TESTING](19-TESTING.md)

This is the access specification for the same app in 08. It creates no additional deliverable or login service.

## Authority chain

1. Registrar verifies guardian relationship, child, permitted actions, effective dates and restrictions through the office process. Record verification actor and evidence reference in restricted storage. Unverified phone, surname and admission number cannot establish access.
2. Issue a short-lived single-use activation through a verified channel. Bind it to the intended identity. Reject expired and reused invitations. Link existing siblings only through verified separate grants.
3. After authentication load current memberships, action scopes and permitted children. Student identity resolves to their own record. Guardian access is the intersection of membership, active link and requested action.
4. No link shows office assistance without exposing matching records. One link opens the authorised subject. Multiple links show a labelled selector. If one person legitimately holds multiple roles, allow only server-granted roles. On a shared phone different people sign out and reauthenticate.
5. When switching child cancel in-flight queries, clear old UI and downloads from memory, revalidate new scope, then fetch new summaries. Key caches by school, account, role, student, session and resource. Suppress obsolete responses. Block switching in a payment confirmation until the draft is safely exited. Never rebind a pending payment to a new child.
6. Revalidate a notification link after sign-in. Show minimal lock-screen text. On revocation invalidate sessions or entitlements, purge on reconnect and deny future downloads. Do not retain offline records requiring immediate revocation.

| Example grant | Allowed | Denied by default |
|---|---|---|
| Self | Own published results and assignment submission | Another student and guardian-only decisions |
| Academic guardian | Attendance and published progress | Payment proofs and consent without separate grant |
| Financial guardian | Assigned invoices and receipts | Academic details and unrelated sibling |
| Authorised decision maker | Permitted leave, PTM and consent | Restricted clinical notes |
| Expired guardian | Support and own account settings | Child data, new alerts and downloads |

Verify with synthetic family A and unrelated family B. Simulate an old network response arriving after switching, a deep link after revocation and a fresh login on the same device. No old data may flash or persist. Test loss of connection while submitting a fee claim. Reuse the original idempotency key and check server status before retry.
