import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import opsDomain from "../../../../../../../packages/domain/src/operations.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, makeDeptRef, mapOpsError, requireOpsStaffApi, writeAuditEvent } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;
const { classifyExitMemberships } = opsDomain;

export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(
    request,
    ["hr.read", "hr.employee.read", "hr.employee.manage", "hr.attendance.manage", "hr.leave.approve", "hr.exit.manage"],
    { allowSetupWhenFlagOff: true }
  );
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const enabled = await isDepartmentEnabled(admin, guard.schoolId, "hr_enabled");
  const previewExitEmpId = request.nextUrl.searchParams.get("previewExitEmployeeId");

  if (previewExitEmpId) {
    if (!guard.hasPerm("hr.exit.manage") && !guard.hasPerm("hr.employee.manage")) {
      return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Exit review permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    }
    const { data: emp } = await admin.from("employees").select("id, full_name, branch_id, profile_id, status").eq("id", previewExitEmpId).eq("school_id", guard.schoolId).maybeSingle();
    if (!emp) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Employee not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);

    const [rawMemR, rolesR, loansR, assetsR, casesR, approvalsR, classesR] = emp.profile_id
      ? await Promise.all([
          admin.from("memberships").select("id, school_id, branch_id, role_id, status, valid_from, valid_to").eq("profile_id", emp.profile_id).eq("status", "active"),
          admin.from("roles").select("id, code, name"),
          admin.from("library_loans").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("borrower_profile_id", emp.profile_id).is("returned_at", null).in("status", ["issued", "overdue", "lost"]),
          admin.from("inventory_assets").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("custodian_profile_id", emp.profile_id).eq("status", "issued"),
          admin.from("family_cases").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("assigned_to", emp.profile_id).in("status", ["open", "in_progress", "escalated"]),
          admin.from("approval_requests").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("requester_profile_id", emp.profile_id).eq("status", "pending"),
          admin.from("teaching_assignments").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("profile_id", emp.profile_id).eq("status", "active"),
        ])
      : [{ data: [] }, { data: [] }, { count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }];

    const roleById = new Map((rolesR.data ?? []).map((r: { id: string; code: string; name: string }) => [r.id, r]));
    const enriched = (rawMemR.data ?? []).map((m: { id: string; school_id: string; branch_id: string | null; role_id: string; status: string }) => ({
      ...m,
      role_code: roleById.get(m.role_id)?.code || "unknown",
      role_name: roleById.get(m.role_id)?.name || "Unknown",
    }));
    const classified = classifyExitMemberships(enriched, { schoolId: guard.schoolId, branchId: emp.branch_id });
    return privateJson(
      {
        success: true,
        requestId: guard.requestId,
        employee: emp,
        memberships: classified,
        obligations: {
          openLoans: loansR.count ?? 0,
          openAssets: assetsR.count ?? 0,
          openCases: casesR.count ?? 0,
          openApprovals: approvalsR.count ?? 0,
          openClasses: classesR.count ?? 0,
        },
      },
      200,
      guard.requestId,
      guard.routeCtx
    );
  }

  const [deptsR, shiftsR, empR, appsR, attR, leavesR, exitsR, balancesR, branchesR] = await Promise.all([
    admin.from("hr_departments").select("id, code, name, status").eq("school_id", guard.schoolId).order("name"),
    admin.from("hr_shifts").select("id, code, name, starts_time, ends_time, weekly_off_days").eq("school_id", guard.schoolId).order("name"),
    admin.from("employees").select("id, employee_no, profile_id, branch_id, department_id, shift_id, full_name, designation, employment_type, joined_on, exited_on, status, credential_expires_on, source_application_id").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(200),
    admin.from("job_applications").select("id, reference_code, applicant_name, status, vacancy_id").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
    admin.from("staff_attendance_entries").select("id, employee_id, work_date, status, correction_reason").eq("school_id", guard.schoolId).order("work_date", { ascending: false }).limit(200),
    admin.from("teacher_leave_requests").select("id, teacher_profile_id, starts_on, ends_on, reason, status, reviewed_by, reviewed_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
    admin.from("staff_exit_checklists").select("id, employee_id, exit_reason, effective_on, status, open_classes_count, open_loans_count, open_assets_count, open_cases_count, open_approvals_count, access_revoked_at, items_json").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(50),
    admin.from("staff_leave_balances").select("id, employee_id, leave_type_id, period_year, allocated_days, used_days").eq("school_id", guard.schoolId).limit(200),
    admin.from("branches").select("id, code, name").eq("school_id", guard.schoolId).order("name"),
  ]);

  const empNameById = new Map((empR.data ?? []).map((e: { id: string; full_name: string }) => [e.id, e.full_name]));
  const [docsR] = await Promise.all([
    admin.from("employee_documents").select("id, employee_id, doc_type, file_name, mime_type, byte_size, expires_on, created_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
  ]);

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      departmentEnabled: enabled,
      departments: deptsR.data ?? [],
      shifts: shiftsR.data ?? [],
      branches: branchesR.data ?? [],
      employees: empR.data ?? [],
      applications: appsR.data ?? [],
      attendance: (attR.data ?? []).map((a: { employee_id: string }) => ({ ...a, employee_name: empNameById.get(a.employee_id) || "Employee" })),
      leaveRequests: leavesR.data ?? [],
      leaveBalances: balancesR.data ?? [],
      documents: (docsR.data ?? []).map((d: { employee_id: string }) => ({ ...d, employee_name: empNameById.get(d.employee_id) || "Employee" })),
      exitChecklists: (exitsR.data ?? []).map((x: { employee_id: string }) => ({ ...x, employee_name: empNameById.get(x.employee_id) || "Employee" })),
    },
    200,
    guard.requestId,
    guard.routeCtx
  );
}

export async function POST(request: NextRequest) {
  const guard = await requireOpsStaffApi(
    request,
    ["hr.employee.manage", "hr.attendance.manage", "hr.leave.approve", "hr.exit.manage"],
    { featureFlagKey: "hr_enabled", requireAal2: true }
  );
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action || "");

  if (action === "create_department") {
    if (!guard.hasPerm("hr.employee.manage")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "HR management permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("hr_departments").insert({ school_id: guard.schoolId, code: String(body?.code || makeDeptRef("D")).trim().toUpperCase(), name: String(body?.name || "").trim(), branch_id: body?.branchId ? String(body.branchId) : null }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, department: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "create_shift") {
    if (!guard.hasPerm("hr.attendance.manage") && !guard.hasPerm("hr.employee.manage")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "HR permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin.from("hr_shifts").insert({ school_id: guard.schoolId, code: String(body?.code || makeDeptRef("SH")).trim().toUpperCase(), name: String(body?.name || "").trim(), starts_time: String(body?.startsTime || "08:00"), ends_time: String(body?.endsTime || "14:00") }).select("*").single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    return privateJson({ success: true, requestId: guard.requestId, shift: data }, 201, guard.requestId, guard.routeCtx);
  }

  // Idempotent job_applications -> employees conversion (D05)
  if (action === "convert_application" || action === "create_employee") {
    if (!guard.hasPerm("hr.employee.manage")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "HR management permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const sourceAppId = body?.applicationId ? String(body.applicationId) : null;
    if (sourceAppId) {
      const { data: existing } = await admin
        .from("employees")
        .select("id, employee_no, full_name, status, source_application_id")
        .eq("school_id", guard.schoolId)
        .eq("source_application_id", sourceAppId)
        .maybeSingle();
      if (existing) {
        return privateJson({ success: true, idempotent: true, requestId: guard.requestId, employee: existing }, 200, guard.requestId, guard.routeCtx);
      }
    }
    let fullName = String(body?.fullName || "").trim();
    if (!fullName && sourceAppId) {
      const { data: appRow } = await admin.from("job_applications").select("applicant_name").eq("id", sourceAppId).eq("school_id", guard.schoolId).maybeSingle();
      fullName = String(appRow?.applicant_name || "").trim();
    }
    if (!fullName) return privateJson(errorEnvelope({ code: "INVALID_INPUT", message: "Employee full name is required.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);

    const { data, error } = await admin
      .from("employees")
      .insert({
        school_id: guard.schoolId,
        branch_id: body?.branchId ? String(body.branchId) : null,
        employee_no: body?.employeeNo ? String(body.employeeNo).trim() : makeDeptRef("EMP"),
        source_application_id: sourceAppId,
        full_name: fullName,
        designation: String(body?.designation || "Staff").trim(),
        employment_type: ["full_time", "part_time", "contract", "visiting"].includes(String(body?.employmentType)) ? String(body?.employmentType) : "full_time",
        joined_on: body?.joinedOn ? String(body.joinedOn) : null,
        department_id: body?.departmentId ? String(body.departmentId) : null,
        shift_id: body?.shiftId ? String(body.shiftId) : null,
        credential_expires_on: body?.credentialExpiresOn ? String(body.credentialExpiresOn) : null,
        status: "active",
        created_by: guard.profileId,
      })
      .select("id, employee_no, full_name, designation, status, source_application_id")
      .single();

    if (error) {
      if (error.code === "23505" && sourceAppId) {
        const { data: existing } = await admin.from("employees").select("id, employee_no, full_name, status, source_application_id").eq("school_id", guard.schoolId).eq("source_application_id", sourceAppId).single();
        return privateJson({ success: true, idempotent: true, requestId: guard.requestId, employee: existing }, 200, guard.requestId, guard.routeCtx);
      }
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    if (sourceAppId) {
      const { error: appErr } = await admin.from("job_applications").update({ status: "hired", reviewed_by: guard.profileId }).eq("id", sourceAppId).eq("school_id", guard.schoolId);
      if (appErr) {
        return privateJson(errorEnvelope({ code: "APPLICATION_SYNC_FAILED", message: "Employee created, but applicant status could not be updated to hired.", requestId: guard.requestId }), 500, guard.requestId, guard.routeCtx);
      }
    }
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "hr.employee_created", entityType: "employee", entityId: data.id, details: { fromApplication: Boolean(sourceAppId) } });
    return privateJson({ success: true, idempotent: false, requestId: guard.requestId, employee: data }, 201, guard.requestId, guard.routeCtx);
  }

  if (action === "transfer_employee") {
    if (!guard.hasPerm("hr.employee.manage")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "HR permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin
      .from("employees")
      .update({
        branch_id: body?.branchId ? String(body.branchId) : null,
        department_id: body?.departmentId ? String(body.departmentId) : null,
        designation: body?.designation ? String(body.designation).trim() : undefined,
        updated_at: new Date().toISOString(),
      })
      .eq("id", String(body?.employeeId || ""))
      .eq("school_id", guard.schoolId)
      .select("id, full_name, branch_id, department_id, designation, status")
      .single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "hr.employee_transferred", entityType: "employee", entityId: data.id });
    return privateJson({ success: true, requestId: guard.requestId, employee: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "mark_attendance") {
    if (!guard.hasPerm("hr.attendance.manage")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Staff attendance permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const { data, error } = await admin
      .from("staff_attendance_entries")
      .upsert(
        {
          school_id: guard.schoolId,
          employee_id: String(body?.employeeId || ""),
          work_date: String(body?.workDate || new Date().toISOString().slice(0, 10)),
          status: String(body?.status || "present"),
          correction_reason: body?.reason ? String(body.reason).slice(0, 200) : null,
          recorded_by: guard.profileId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "school_id,employee_id,work_date" }
      )
      .select("id, employee_id, work_date, status")
      .single();
    if (error) {
      const m = mapOpsError(error);
      return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
    }
    return privateJson({ success: true, requestId: guard.requestId, attendance: data }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "decide_leave") {
    if (!guard.hasPerm("hr.leave.approve")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Leave approval permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const leaveId = String(body?.leaveId || "");
    const decision = body?.decision === "approved" ? "approved" : "rejected";
    const { data: leave } = await admin.from("teacher_leave_requests").select("*").eq("id", leaveId).eq("school_id", guard.schoolId).maybeSingle();
    if (!leave) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Leave request not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);
    if (leave.status !== "pending") return privateJson({ success: true, idempotent: true, requestId: guard.requestId, leave }, 200, guard.requestId, guard.routeCtx);

    const { data: upd, error } = await admin
      .from("teacher_leave_requests")
      .update({ status: decision, decision_note: body?.note ? String(body.note).slice(0, 300) : null, reviewed_by: guard.profileId, reviewed_at: new Date().toISOString() })
      .eq("id", leaveId).eq("status", "pending")
      .select("*").maybeSingle();
    if (error || !upd) return privateJson(errorEnvelope({ code: "CONFLICT", message: "Leave already decided.", requestId: guard.requestId }), 409, guard.requestId, guard.routeCtx);

    if (decision === "approved") {
      const { data: emp } = await admin.from("employees").select("id").eq("school_id", guard.schoolId).eq("profile_id", leave.teacher_profile_id).maybeSingle();
      if (emp) {
        const start = new Date(`${leave.starts_on}T00:00:00Z`);
        const end = new Date(`${leave.ends_on}T00:00:00Z`);
        for (let d = new Date(start); d <= end && d.getTime() - start.getTime() <= 31 * 86400_000; d.setUTCDate(d.getUTCDate() + 1)) {
          await admin.from("staff_attendance_entries").upsert(
            {
              school_id: guard.schoolId,
              employee_id: emp.id,
              work_date: d.toISOString().slice(0, 10),
              status: "leave",
              source_leave_id: leave.id,
              recorded_by: guard.profileId,
              approved_by: guard.profileId,
            },
            { onConflict: "school_id,employee_id,work_date" }
          );
        }
      }
    }
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: `hr.leave_${decision}`, entityType: "teacher_leave_request", entityId: leaveId });
    return privateJson({ success: true, requestId: guard.requestId, leave: upd }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "initiate_exit" || action === "complete_exit") {
    if (!guard.hasPerm("hr.exit.manage")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "Exit management permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const empId = String(body?.employeeId || "");
    const { data: emp } = await admin.from("employees").select("*").eq("id", empId).eq("school_id", guard.schoolId).maybeSingle();
    if (!emp) return privateJson(errorEnvelope({ code: "NOT_FOUND", message: "Employee not found.", requestId: guard.requestId }), 404, guard.requestId, guard.routeCtx);

    if (action === "initiate_exit") {
      const [loansR, assetsR, casesR, approvalsR, classesR] = emp.profile_id
        ? await Promise.all([
            admin.from("library_loans").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("borrower_profile_id", emp.profile_id).is("returned_at", null).in("status", ["issued", "overdue", "lost"]),
            admin.from("inventory_assets").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("custodian_profile_id", emp.profile_id).eq("status", "issued"),
            admin.from("family_cases").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("assigned_to", emp.profile_id).in("status", ["open", "in_progress", "escalated"]),
            admin.from("approval_requests").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("requester_profile_id", emp.profile_id).eq("status", "pending"),
            admin.from("teaching_assignments").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("profile_id", emp.profile_id).eq("status", "active"),
          ])
        : [{ count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }];
      const { data: cl, error } = await admin
        .from("staff_exit_checklists")
        .insert({
          school_id: guard.schoolId,
          employee_id: emp.id,
          exit_reason: String(body?.exitReason || "resignation").slice(0, 200),
          effective_on: String(body?.effectiveOn || new Date().toISOString().slice(0, 10)),
          status: "in_progress",
          open_loans_count: loansR.count ?? 0,
          open_assets_count: assetsR.count ?? 0,
          open_cases_count: casesR.count ?? 0,
          open_approvals_count: approvalsR.count ?? 0,
          open_classes_count: classesR.count ?? 0,
          initiated_by: guard.profileId,
        })
        .select("*").single();
      if (error) {
        const m = mapOpsError(error);
        return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx);
      }
      return privateJson({ success: true, requestId: guard.requestId, checklist: cl }, 201, guard.requestId, guard.routeCtx);
    }

    // R3: Classify memberships so ONLY employment-linked staff memberships in this school/branch are revoked.
    // Guardian, student, and other-school/other-branch memberships are ALWAYS preserved!
    let staffMembershipIds: string[] = [];
    if (emp.profile_id) {
      const [{ data: rawMem }, { data: rolesData }] = await Promise.all([
        admin.from("memberships").select("id, school_id, branch_id, role_id, status").eq("profile_id", emp.profile_id).eq("status", "active"),
        admin.from("roles").select("id, code"),
      ]);
      const roleMap = new Map((rolesData ?? []).map((r: { id: string; code: string }) => [r.id, r.code]));
      const enriched = (rawMem ?? []).map((m: { id: string; school_id: string; branch_id: string | null; role_id: string; status: string }) => ({
        ...m,
        role_code: roleMap.get(m.role_id) || "unknown",
      }));
      const classified = classifyExitMemberships(enriched, { schoolId: guard.schoolId, branchId: emp.branch_id });
      const selectedIds = Array.isArray(body?.staffMembershipIds) ? (body.staffMembershipIds as string[]) : null;
      if (classified.ambiguous.length > 0 && !selectedIds) {
        return privateJson(
          errorEnvelope({
            code: "AMBIGUOUS_MEMBERSHIPS_REVIEW_REQUIRED",
            message: "This staff member holds school-wide memberships across branches. Review and explicitly select which staff memberships to end.",
            requestId: guard.requestId,
          }),
          409,
          guard.requestId,
          guard.routeCtx
        );
      }
      staffMembershipIds = selectedIds ?? classified.revoke.map((m) => m.id);
    }

    const { data: rpcRes, error: rpcErr } = await admin.rpc("p7_complete_staff_exit_atomic", {
      p_school_id: guard.schoolId,
      p_employee_id: emp.id,
      p_actor_id: guard.profileId,
      p_effective_on: String(body?.effectiveOn || new Date().toISOString().slice(0, 10)),
      p_staff_membership_ids: staffMembershipIds,
      p_allow_with_open_obligations: Boolean(body?.allowWithOpenObligations),
      p_exit_note: body?.exitReason ? String(body.exitReason).slice(0, 200) : null,
    });

    if (rpcErr || !rpcRes?.ok) {
      const code = String(rpcRes?.code || "EXIT_FAILED");
      const status = code === "PROTECTED_MEMBERSHIP_INCLUDED" ? 403 : code === "OPEN_OBLIGATIONS_BLOCK_EXIT" ? 409 : 400;
      const msg =
        code === "PROTECTED_MEMBERSHIP_INCLUDED"
          ? "Guardian, student, and other-school memberships cannot be revoked during staff exit."
          : code === "OPEN_OBLIGATIONS_BLOCK_EXIT"
            ? "Resolve open classes, assets, library loans, cases, or approvals before completing exit."
            : "Could not complete employee exit.";
      return privateJson(errorEnvelope({ code, message: msg, requestId: guard.requestId }), status, guard.requestId, guard.routeCtx);
    }

    return privateJson({ success: true, requestId: guard.requestId, result: rpcRes }, 200, guard.requestId, guard.routeCtx);
  }

  if (action === "record_document") {
    if (!guard.hasPerm("hr.employee.manage")) return privateJson(errorEnvelope({ code: "FORBIDDEN", message: "HR management permission required.", requestId: guard.requestId }), 403, guard.requestId, guard.routeCtx);
    const employeeId = String(body?.employeeId || "");
    const filename = String(body?.filename || "document.pdf").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
    const objectKey = `${guard.schoolId}/${employeeId}/${crypto.randomUUID()}-${filename}`;
    const byteSize = Math.max(1, Math.min(20_000_000, Math.round(Number(body?.byteSize || 1024))));
    const { data, error } = await admin
      .from("employee_documents")
      .insert({
        school_id: guard.schoolId,
        employee_id: employeeId,
        doc_type: String(body?.docType || "id_proof").slice(0, 60),
        object_key: objectKey,
        file_name: filename,
        mime_type: String(body?.mimeType || "application/pdf").slice(0, 80),
        byte_size: byteSize,
        sha256_hex: String(body?.sha256Hex || "0".repeat(64)).slice(0, 64),
        expires_on: body?.expiresOn ? String(body.expiresOn) : null,
        uploaded_by: guard.profileId,
      })
      .select("id, employee_id, doc_type, file_name, mime_type, byte_size, expires_on")
      .single();
    if (error) { const m = mapOpsError(error); return privateJson(errorEnvelope({ code: m.code, message: m.message, requestId: guard.requestId }), m.status, guard.requestId, guard.routeCtx); }
    const { data: signed } = await admin.storage.from("hr-documents").createSignedUploadUrl(objectKey);
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "hr.document_recorded", entityType: "employee_document", entityId: data.id });
    return privateJson({ success: true, requestId: guard.requestId, document: data, uploadUrl: signed?.signedUrl ?? null }, 201, guard.requestId, guard.routeCtx);
  }

  return privateJson(errorEnvelope({ code: "INVALID_ACTION", message: "Unsupported HR action.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
}
