import { PublicationListView } from "@/components/public/PublicationListView";

export default function FaqPage() {
  return (
    <PublicationListView
      pubType="faq"
      heading="Frequently Asked Questions"
      description="Approved answers from SKP Sainik Public School on admissions, school timing, and daily procedures."
      emptyMessage="No FAQs are published yet. You can ask the SKP assistant in the corner or contact the office."
    />
  );
}
