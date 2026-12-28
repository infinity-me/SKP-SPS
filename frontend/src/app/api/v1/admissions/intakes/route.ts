import { createSupabasePublicClient } from "@/lib/supabase/server";
import { fetchOpenAdmissionIntakes } from "@/lib/admissions/intakes";
import { publicJsonResponse } from "@/lib/phase3/server-db";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = createSupabasePublicClient();
  const res = await fetchOpenAdmissionIntakes(supabase);
  return publicJsonResponse(
    {
      success: true,
      intakes: res.intakes,
      openCount: res.openCount,
      checkedAt: new Date().toISOString(),
      available: res.available,
    },
    30
  );
}
