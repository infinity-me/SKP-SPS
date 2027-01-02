import { PublicationListView } from "@/components/public/PublicationListView";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import { fetchPublicSchool } from "@/lib/public-data";
import { getServerPublicLocale } from "@/lib/i18n/public-locale-server";
import { pText } from "@/lib/i18n/public-locale";
import { formatBoardAffiliationLabel } from "@/lib/school";

export const dynamic = "force-dynamic";

export default async function DisclosuresPage() {
  const supabase = createSupabasePublicClient();
  const [{ school }, locale] = await Promise.all([
    fetchPublicSchool(supabase),
    getServerPublicLocale(),
  ]);
  const boardLabel = formatBoardAffiliationLabel(school.affiliationCode, locale);
  const rows: Array<{ label: string; value: string }> = [];
  if (boardLabel) {
    rows.push({ label: pText(locale, "Board affiliation", "बोर्ड संबद्धता"), value: boardLabel });
  }
  if (school.udiseCode) {
    rows.push({ label: pText(locale, "UDISE code", "यूडाइस कोड"), value: school.udiseCode });
  }
  if (school.directorName) {
    rows.push({ label: pText(locale, "Director", "निदेशक"), value: school.directorName });
  }
  if (school.principalName) {
    rows.push({ label: pText(locale, "Principal", "प्रधानाचार्य"), value: school.principalName });
  }

  return (
    <>
      {rows.length > 0 && (
        <section className="bg-[#f3f6fa] px-6 pt-10 text-[#172b40]">
          <div className="mx-auto max-w-5xl rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-heading text-lg font-bold text-[#183451]">
              {pText(locale, "Official School Details", "आधिकारिक विद्यालय विवरण")}
            </h2>
            <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
              {rows.map((r) => (
                <div key={r.label}>
                  <dt className="font-semibold text-slate-600">{r.label}</dt>
                  <dd className="mt-0.5 text-[#172b40]">{r.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      )}
      <PublicationListView
        pubType="disclosure"
        heading={pText(locale, "Mandatory Disclosures", "अनिवार्य प्रकटीकरण")}
        description={pText(
          locale,
          "Verified public school documents and official compliance disclosures published by management.",
          "प्रबंधन द्वारा प्रकाशित सत्यापित सार्वजनिक विद्यालय दस्तावेज़ और आधिकारिक अनुपालन प्रकटीकरण।"
        )}
        emptyMessage={pText(
          locale,
          "Official disclosure documents will appear here once approved and published by the school office.",
          "विद्यालय कार्यालय द्वारा अनुमोदित एवं प्रकाशित होने के बाद आधिकारिक प्रकटीकरण दस्तावेज़ यहाँ दिखाई देंगे।"
        )}
      />
    </>
  );
}
