"use client";
import { CmsEntityPanel } from "@/components/cms/CmsEntityPanel";

export default function CmsCampaignsPage() {
  return (
    <CmsEntityPanel
      entity="campaigns"
      activePath="/cms/campaigns"
      title="Banners & Announcements"
      description="Create dated website banners or restrained frequency-capped popups with IST start and expiry."
      fields={[
        { name: "kind", label: "Display style", type: "select", options: [{ value: "banner", label: "Banner" }, { value: "popup", label: "Popup" }] },
        { name: "audience", label: "Audience", type: "select", options: [{ value: "public", label: "Public website" }, { value: "families", label: "Signed-in families" }, { value: "staff", label: "Staff" }] },
        { name: "locale", label: "Language", type: "select", options: [{ value: "en", label: "English" }, { value: "hi", label: "हिन्दी" }] },
        { name: "title", label: "Title", required: true },
        { name: "dismiss_key", label: "Short unique code (for dismissing)" },
        { name: "frequency_hours", label: "Show again after (hours)", type: "number" },
        { name: "cta_label", label: "Button label (optional)" },
        { name: "cta_link", label: "Button link (/admission)" },
        { name: "starts_at", label: "Show from (IST, optional)", type: "datetime-local" },
        { name: "ends_at", label: "Hide after (IST, optional)", type: "datetime-local" },
        { name: "body", label: "Message", type: "textarea", required: true },
      ]}
    />
  );
}
