import { NextRequest } from "next/server";
import { z } from "zod";
import { flattenFieldErrors, privateJson, requireAdminApi } from "@/lib/auth/admin-guard";
import contracts from "../../../../../../../packages/contracts/src/index.js";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

const CreateSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("class"),
    code: z.string().trim().min(1).max(32),
    name: z.string().trim().min(1).max(80),
    sort_order: z.number().int().min(0).max(999).default(0),
  }),
  z.object({
    kind: z.literal("section"),
    class_id: z.string().uuid(),
    name: z.string().trim().min(1).max(20),
    capacity: z.number().int().min(1).max(200).default(40),
  }),
]);

export async function GET(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage", "reports.management"], {
    requireAal2: true,
  });
  if (!guard.ok) return guard.response;

  const [classesRes, sectionsRes] = await Promise.all([
    guard.routeCtx.supabase
      .from("classes")
      .select("id, code, name, sort_order, created_at")
      .eq("school_id", guard.schoolId)
      .order("sort_order", { ascending: true }),
    guard.routeCtx.supabase
      .from("sections")
      .select("id, class_id, name, capacity, created_at")
      .eq("school_id", guard.schoolId)
      .order("name", { ascending: true }),
  ]);

  if (classesRes.error || sectionsRes.error) {
    return privateJson(
      errorEnvelope({ code: "QUERY_FAILED", message: "Failed to load classes and sections.", requestId: guard.requestId }),
      500,
      guard.requestId,
      guard.routeCtx
    );
  }

  const byClass = new Map<string, Array<{ id: string; class_id: string; name: string; capacity: number; created_at: string }>>();
  for (const sec of sectionsRes.data ?? []) {
    const list = byClass.get(sec.class_id) ?? [];
    list.push(sec);
    byClass.set(sec.class_id, list);
  }

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      items: (classesRes.data ?? []).map((cls) => ({
        ...cls,
        sections: byClass.get(cls.id) ?? [],
      })),
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi(request, ["settings.manage"], { requireAal2: true });
  if (!guard.ok) return guard.response;

  const parsed = CreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return privateJson(
      errorEnvelope({
        code: "VALIDATION_FAILED",
        message: "Invalid class or section input.",
        fieldErrors: flattenFieldErrors(parsed.error.flatten().fieldErrors),
        requestId: guard.requestId,
      }),
      422,
      guard.requestId,
      guard.routeCtx
    );
  }

  if (parsed.data.kind === "class") {
    const { data, error } = await guard.routeCtx.supabase
      .from("classes")
      .insert({
        school_id: guard.schoolId,
        code: parsed.data.code.toUpperCase(),
        name: parsed.data.name,
        sort_order: parsed.data.sort_order,
      })
      .select("id, code, name, sort_order, created_at")
      .single();

    if (error) {
      return privateJson(
        errorEnvelope({ code: "CREATE_FAILED", message: "Could not create class (check duplicate code).", requestId: guard.requestId }),
        400,
        guard.requestId,
        guard.routeCtx
      );
    }
    return privateJson(
      { success: true, requestId: guard.requestId, kind: "class", item: { ...data, sections: [] } },
      201,
      guard.requestId,
      guard.routeCtx
    );
  }

  const { data, error } = await guard.routeCtx.supabase
    .from("sections")
    .insert({
      school_id: guard.schoolId,
      class_id: parsed.data.class_id,
      name: parsed.data.name.toUpperCase(),
      capacity: parsed.data.capacity,
    })
    .select("id, class_id, name, capacity, created_at")
    .single();

  if (error) {
    return privateJson(
      errorEnvelope({ code: "CREATE_FAILED", message: "Could not create section (check duplicate name for class).", requestId: guard.requestId }),
      400,
      guard.requestId,
      guard.routeCtx
    );
  }
  return privateJson(
    { success: true, requestId: guard.requestId, kind: "section", item: data },
    201,
    guard.requestId,
    guard.routeCtx
  );
}
