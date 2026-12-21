"use client";
import { CmsEntityPanel } from "@/components/cms/CmsEntityPanel";

export default function CmsMediaPage() {
  return (
    <CmsEntityPanel
      entity="media"
      activePath="/cms/media"
      title="Media Library"
      description="Register approved public photos with descriptions and consent confirmation. Private student documents stay strictly separate."
      fields={[
        { name: "object_key", label: "Public image path (e.g. /images/campus-front-768.webp)", required: true },
        { name: "category", label: "Category" },
        { name: "alt_en", label: "Description for accessibility (English)", required: true },
        { name: "alt_hi", label: "Description (Hindi, optional)" },
        { name: "caption_en", label: "Caption (optional)" },
        { name: "consent_reference", label: "Consent reference" },
        { name: "consent_verified", label: "Permission / consent confirmed for public display", type: "checkbox" },
      ]}
    />
  );
}
