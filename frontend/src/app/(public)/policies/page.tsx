import { PublicationListView } from "@/components/public/PublicationListView";

export default function PoliciesPage() {
  return (
    <PublicationListView
      pubType="policy"
      heading="School Policies"
      description="Approved privacy, safety, fee, and academic policies."
      emptyMessage="School policies will be listed here once published by the office."
    />
  );
}
