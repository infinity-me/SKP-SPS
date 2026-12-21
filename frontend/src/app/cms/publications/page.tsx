"use client";
import { CmsEntityPanel } from "@/components/cms/CmsEntityPanel";

export default function CmsPublicationsPage() {
  return (
    <div className="space-y-8">
      <CmsEntityPanel
        entity="publications"
        activePath="/cms/publications"
        title="Circulars, Rules, Disclosures & FAQs"
        description="Versioned public documents and approved answers with effective dates."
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
          { name: "effective_on", label: "Effective date", type: "date" },
          { name: "summary", label: "Short summary" },
          { name: "expires_on", label: "Expiry date (optional)", type: "date" },
          { name: "body", label: "Full text", type: "textarea" },
        ]}
      />
      <CmsEntityPanel
        entity="notices"
        activePath="/cms/publications"
        title="Dated Notices"
        description="Displayed on the homepage, /notices page, urgent strip, and school assistant."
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
          { name: "body", label: "Notice text", type: "textarea", required: true },
        ]}
      />
    </div>
  );
}
