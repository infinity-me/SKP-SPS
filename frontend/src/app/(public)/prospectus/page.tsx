import { PublicationListView } from "@/components/public/PublicationListView";

export default function ProspectusPage() {
  return (
    <PublicationListView
      pubType="prospectus"
      heading="School Prospectus"
      description="Published overview and admission handbook documents from SKP Sainik Public School."
      emptyMessage="No prospectus document is published right now. Contact the school office or visit campus for printed details."
    />
  );
}
