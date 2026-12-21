import { PublicationListView } from "@/components/public/PublicationListView";

export default function RulesPage() {
  return (
    <PublicationListView
      pubType="rule"
      heading="Rules & Regulations"
      description="Approved student conduct, uniform, attendance, and campus guidelines."
      emptyMessage="School rules are being prepared for publication by the office."
    />
  );
}
