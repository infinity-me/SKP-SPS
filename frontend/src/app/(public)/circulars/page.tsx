import { PublicationListView } from "@/components/public/PublicationListView";

export default function CircularsPage() {
  return (
    <PublicationListView
      pubType="circular"
      heading="School Circulars"
      description="Approved circulars issued by the school office with effective dates."
      emptyMessage="No published circulars are available right now."
    />
  );
}
