"use client";
import { CmsEntityPanel } from "@/components/cms/CmsEntityPanel";

export default function CmsCampaignsPage() {
  return (
    <CmsEntityPanel
      entity="campaigns"
      activePath="/cms/campaigns"
      title="Banners & Announcements"
      description="Create dated website banners or restrained frequency-capped popups."
      fields={[
        { name: "kind", label: "Display style", type: "select", options: [{ value: "banner", label: "Banner" }, { value: "popup", label: "Popup" }] },
        { name: "audience", label: "Audience", type: "select", options: [{ value: "public", label: "Public website" }, { value: "families", label: "Signed-in families" }, { value: "staff", label: "Staff" }] },
        { name: "title", label: "Title", required: true },
        { name: "dismiss_key", label: "Short unique code (for dismissing)" },
        { name: "cta_label", label: "Button label (optional)" },
        { name: "cta_link", label: "Button link (/admission)" },
        { name: "body", label: "Message", type: "textarea", required: true },
      ]}
    />
  );
}
