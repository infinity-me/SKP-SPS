import { PublicationListView } from "@/components/public/PublicationListView";

export default function DisclosuresPage() {
  return (
    <PublicationListView
      pubType="disclosure"
      heading="Mandatory Disclosures"
      description="Verified public school documents and official compliance disclosures published by management."
      emptyMessage="Official disclosure documents will appear here once approved and published by the school office."
    />
  );
}
