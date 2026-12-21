import { NextRequest } from "next/server";
import { z } from "zod";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const CreateSubjectSchema = z.object({
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(100),
});

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage", "reports.management"], {
    requireAal2: true,
  });
  if (!guard.ok) return guard.response;

  const { data, error } = await guard.routeCtx.supabase
    .from("subjects")
    .select("id, code, name, created_at")
    .eq("school_id", guard.schoolId)
    .order("name", { ascending: true });

  if (error) {
    return privateJson(
      errorEnvelope({ code: "QUERY_FAILED", message: "Failed to load subjects.", requestId: guard.requestId }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    { success: true, requestId: guard.requestId, items: data ?? [] },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const parsed = CreateSubjectSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Provide a valid subject code and name.",
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { data, error } = await guard.routeCtx.supabase
    .from("subjects")
    .insert({
      school_id: guard.schoolId,
      code: parsed.data.code.toUpperCase(),
      name: parsed.data.name,
    })
    .select("id, code, name, created_at")
    .single();

  if (error) {
    return privateJson(
      errorEnvelope({ code: "CREATE_FAILED", message: "Could not create subject (check duplicate code).", requestId: guard.requestId }),
      400,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    { success: true, requestId: guard.requestId, item: data },
    201,
    guard.requestId,
    guard.routeCtx
  );
}
