"use client";
import { CmsEntityPanel } from "@/components/cms/CmsEntityPanel";

export default function CmsPublicationsPage() {
  return (
    <div className="space-y-8">
      <CmsEntityPanel
        entity="publications"
        activePath="/cms/publications"
        title="Circulars, Rules, Disclosures, Prospectus & FAQs"
        description="Versioned public documents and approved answers with effective dates in school time (IST)."
        fields={[
          { name: "pub_type", label: "Type", type: "select", options: [
            { value: "circular", label: "Circular" },
            { value: "rule", label: "Rule" },
            { value: "disclosure", label: "Mandatory disclosure" },
            { value: "policy", label: "Policy" },
            { value: "prospectus", label: "Prospectus" },
            { value: "faq", label: "FAQ" },
          ]},
          { name: "locale", label: "Language", type: "select", options: [{ value: "en", label: "English" }, { value: "hi", label: "हिन्दी" }] },
          { name: "title", label: "Title", required: true },
          { name: "effective_on", label: "Effective date (IST)", type: "date" },
          { name: "summary", label: "Short summary" },
          { name: "expires_on", label: "Expiry date (optional)", type: "date" },
          { name: "body", label: "Full text", type: "textarea" },
        ]}
      />
      <CmsEntityPanel
        entity="notices"
        activePath="/cms/publications"
        title="Dated Notices"
        description="Displayed on the homepage, /notices page, urgent strip, and local school assistant."
        fields={[
          { name: "title", label: "Notice title", required: true },
          { name: "category", label: "Category", type: "select", options: [
            { value: "general", label: "General" },
            { value: "urgent", label: "Urgent strip" },
            { value: "academic", label: "Academic" },
            { value: "admission", label: "Admission" },
            { value: "exam", label: "Exam" },
            { value: "holiday", label: "Holiday" },
          ]},
          { name: "locale", label: "Language", type: "select", options: [{ value: "en", label: "English" }, { value: "hi", label: "हिन्दी" }] },
          { name: "action_link", label: "Optional link (/admission)" },
          { name: "publish_at", label: "Publish from (IST, optional)", type: "datetime-local" },
          { name: "expire_at", label: "Expire after (IST, optional)", type: "datetime-local" },
          { name: "body", label: "Notice text", type: "textarea", required: true },
        ]}
      />
      <CmsEntityPanel
        entity="calendar"
        activePath="/cms/publications"
        title="School Calendar Events"
        description="Published holidays, exams, meetings, and events used on /calendar and the local school assistant."
        fields={[
          { name: "title", label: "Event title", required: true },
          { name: "event_type", label: "Event type", type: "select", options: [
            { value: "holiday", label: "Holiday" },
            { value: "exam", label: "Exam" },
            { value: "event", label: "Event" },
            { value: "meeting", label: "Meeting" },
            { value: "vacation", label: "Vacation" },
          ]},
          { name: "starts_on", label: "Start date (IST)", type: "date", required: true },
          { name: "ends_on", label: "End date (IST)", type: "date", required: true },
          { name: "locale", label: "Language", type: "select", options: [{ value: "en", label: "English" }, { value: "hi", label: "हिन्दी" }] },
          { name: "is_school_closed", label: "School remains closed on these dates", type: "checkbox" },
          { name: "description", label: "Details (optional)", type: "textarea" },
        ]}
      />
    </div>
  );
}
