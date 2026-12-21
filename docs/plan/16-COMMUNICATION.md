# 16 · Inbox, email and WhatsApp

SKP Sainik Public School • Implementation specification v2

[00-MASTER-PROMPT](00-MASTER-PROMPT.md) · [20-ROADMAP](20-ROADMAP.md) · [03-SECURITY](03-SECURITY.md) · [08-FAMILY-APP](08-FAMILY-APP.md) · [13-FINANCE](13-FINANCE.md) · [15-CHATBOT](15-CHATBOT.md) · [18-DEPLOYMENT](18-DEPLOYMENT.md) · [19-TESTING](19-TESTING.md)

## Notification routing

| Event | Audience | Default content and action |
|---|---|---|
| application.submitted | Verified applicant and assigned office | Reference and secure status link |
| claim.submitted | Payer and finance queue | Tracking ID and pending status |
| payment.posted | Authorised payer | Receipt available in portal |
| attendance.absent | Eligible guardian | Review dated attendance record |
| results.released | Eligible student and guardian | Open published term |
| ptm.booked | Participants | Date, time and reschedule link |
| incident.urgent | Approved affected group | Approved directions and office contact |

English subject sample: “SKP • Payment under review”. Body: “We received your payment details. Track request {{reference}} in the Family app. A receipt will appear after the school confirms the bank credit.”

Hindi sample: “आपके भुगतान का विवरण मिल गया है। स्कूल द्वारा बैंक में राशि की पुष्टि के बाद रसीद उपलब्ध होगी। अनुरोध संख्या {{reference}} है।”

WhatsApp menu: language → admissions, calendar, published fees, secure Family login or staff help. Admissions branches to eligibility, apply and status. Never reveal child records in a chat reply. STOP suppresses further optional sends immediately. Record the consent source and time before enabling a subscription again. Validate template variables and current provider requirements before activation.

Workers recheck recipient permissions at send time. In strict mode hold external sends and show staff manual action. Never replay old alerts in bulk when enabling a channel. Provide sandbox preview with synthetic recipients and suppression checks.

### Email and notifications

Use school-domain SMTP for transactional mail and configure Supabase Auth SMTP separately for invitation and recovery. Define sender, reply-to and responsible department. Set up SPF, DKIM and DMARC with domain owner. Use bilingual HTML and plain text, versioned templates, escaped values and portal links. Do not email passwords, sensitive report attachments or complete bank references. Preview and test on a sandbox mailbox. Keep transactional, emergency and promotional preferences separate.

Write outbox rows in the business transaction. Deduplicate by event, recipient, channel and template version. Use scheduled bounded workers with leases, exponential backoff, maximum attempts and dead-letter review. Handle unknown send outcomes by checking provider status when available. Track queued, accepted, delivered where confirmed, failed, bounced and suppressed. Never equate SMTP acceptance with delivery. Honour quiet hours, opt-outs, invalid addresses and language preferences. Support digest, test mode, resend audit, failed-recipient report and escalation. Keep portal records available even if all delivery services fail.

### WhatsApp

Implement an optional official WhatsApp Business Platform adapter behind a feature flag. Use a school-owned number, approved account and messaging templates, recorded channel consent and opt-out. Verify webhook challenge and request signature against raw body. Persist unique inbound event IDs, acknowledge quickly, process asynchronously and handle duplicate/out-of-order status updates. Follow current customer service window and template rules. Provide language selection, FAQ, admissions, notices, secure fee link, receipt link, PTM, transport alert and office handoff. Stop automation while a human owns a conversation. Do not identify a child by WhatsApp number alone. Never ask for OTP, proof or financial credentials in chat. No browser automation, personal-session bots or unofficial WhatsApp libraries.

If external delivery is disallowed or unconfigured, show “Manual delivery required”, provide approved copyable text, and log manual action separately. No fake delivered state. Track transport costs and quotas. Test disabled channels, STOP, duplicate events, malformed webhook, provider outage, bounced email and revoked guardian.
