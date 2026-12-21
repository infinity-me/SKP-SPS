import { NextRequest } from "next/server";
import { z } from "zod";
import { privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const CreateYearSchema = z.object({
  code: z.string().trim().min(4).max(20),
  starts_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  ends_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  is_active: z.boolean().optional().default(false),
});

const ActivateYearSchema = z.object({
  id: z.string().uuid(),
  is_active: z.boolean(),
});

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage", "reports.management"], {
    requireAal2: true,
  });
  if (!guard.ok) return guard.response;

  const { data, error } = await guard.routeCtx.supabase
    .from("academic_years")
    .select("id, code, starts_on, ends_on, is_active, created_at, version")
    .eq("school_id", guard.schoolId)
    .order("starts_on", { ascending: false });

  if (error) {
    return privateJson(
      errorEnvelope({ code: "QUERY_FAILED", message: "Failed to load academic sessions.", requestId: guard.requestId }),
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

  const parsed = CreateYearSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.ends_on <= parsed.data.starts_on) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Provide a valid session code with end date after start date.",
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  if (parsed.data.is_active) {
    await guard.routeCtx.supabase
      .from("academic_years")
      .update({ is_active: false })
      .eq("school_id", guard.schoolId)
      .eq("is_active", true);
  }

  const { data, error } = await guard.routeCtx.supabase
    .from("academic_years")
    .insert({
      school_id: guard.schoolId,
      code: parsed.data.code,
      starts_on: parsed.data.starts_on,
      ends_on: parsed.data.ends_on,
      is_active: parsed.data.is_active,
    })
    .select("id, code, starts_on, ends_on, is_active, created_at, version")
    .single();

  if (error) {
    return privateJson(
      errorEnvelope({ code: "CREATE_FAILED", message: "Could not create academic session (check duplicate code).", requestId: guard.requestId }),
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

export async function PATCH(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const parsed = ActivateYearSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({ code: "VALIDATION_FAILED", message: "Invalid session update.", requestId: guard.requestId }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  if (parsed.data.is_active) {
    await guard.routeCtx.supabase
      .from("academic_years")
      .update({ is_active: false })
      .eq("school_id", guard.schoolId)
      .eq("is_active", true)
      .neq("id", parsed.data.id);
  }

  const { data, error } = await guard.routeCtx.supabase
    .from("academic_years")
    .update({ is_active: parsed.data.is_active })
    .eq("school_id", guard.schoolId)
    .eq("id", parsed.data.id)
    .select("id, code, starts_on, ends_on, is_active, created_at, version")
    .single();

  if (error) {
    return privateJson(
      errorEnvelope({ code: "UPDATE_FAILED", message: "Could not update academic session.", requestId: guard.requestId }),
      400,
      guard.requestId,
      guard.routeCtx
    );
  }

  return privateJson(
    { success: true, requestId: guard.requestId, item: data },
    200,
    guard.requestId,
    guard.routeCtx
  );
}
