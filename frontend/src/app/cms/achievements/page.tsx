"use client";
import { CmsEntityPanel } from "@/components/cms/CmsEntityPanel";

export default function CmsAchievementsPage() {
  return (
    <div className="space-y-8">
      <CmsEntityPanel
        entity="achievements"
        activePath="/cms/achievements"
        title="Approved Achievements & Honours"
        description="Only entries with verified consent can appear publicly on /achievements and /toppers."
        fields={[
          { name: "title", label: "Achievement title", required: true },
          { name: "year_label", label: "Year (e.g. 2026)", required: true },
          { name: "category", label: "Category", type: "select", options: [
            { value: "academic", label: "Academic" },
            { value: "sports", label: "Sports" },
            { value: "cultural", label: "Cultural" },
            { value: "ncc", label: "NCC / Discipline" },
            { value: "school_award", label: "School Award" },
          ]},
          { name: "honoree_display_name", label: "Display name (consented)" },
          { name: "class_label", label: "Class" },
          { name: "score_summary", label: "Summary (e.g. 95%)" },
          { name: "consent_reference", label: "Consent reference" },
          { name: "consent_verified", label: "Consent confirmed for public display", type: "checkbox" },
        ]}
      />
      <CmsEntityPanel
        entity="faculty"
        activePath="/cms/achievements"
        title="Public Faculty Directory"
        description="Consented teaching profiles only — no personal phone numbers or HR details."
        fields={[
          { name: "display_name", label: "Name", required: true },
          { name: "designation", label: "Role / designation", required: true },
          { name: "department", label: "Department" },
          { name: "qualification", label: "Qualification" },
          { name: "bio", label: "Short introduction", type: "textarea" },
          { name: "consent_verified", label: "Consent confirmed for public display", type: "checkbox" },
        ]}
      />
    </div>
  );
}
