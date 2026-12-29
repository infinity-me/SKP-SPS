import { NextRequest } from "next/server";
import contracts from "../../../../../../../packages/contracts/src/index.js";
import { privateJson } from "@/lib/auth/admin-guard";
import { getOpsAdminClient, isDepartmentEnabled, makeDeptRef, mapOpsError, requireOpsStaffApi, writeAuditEvent } from "@/server/operations/db";

export const dynamic = "force-dynamic";

const { errorEnvelope } = contracts;

export async function GET(request: NextRequest) {
  const guard = await requireOpsStaffApi(
    request,
    ["hr.read", "hr.employee.read", "hr.employee.manage", "hr.attendance.manage", "hr.leave.approve"],
    { allowSetupWhenFlagOff: true }
  );
  if (!guard.ok) return guard.response;
  const admin = getOpsAdminClient();
  if (!admin) return privateJson(errorEnvelope({ code: "SERVICE_UNAVAILABLE", message: "Service unavailable.", requestId: guard.requestId }), 503, guard.requestId, guard.routeCtx);

  const enabled = await isDepartmentEnabled(admin, guard.schoolId, "hr_enabled");
  const [deptsR, shiftsR, empR, appsR, attR, leavesR, exitsR] = await Promise.all([
    admin.from("hr_departments").select("id, code, name, status").eq("school_id", guard.schoolId).order("name"),
    admin.from("hr_shifts").select("id, code, name, starts_time, ends_time, weekly_off_days").eq("school_id", guard.schoolId).order("name"),
    admin.from("employees").select("id, employee_no, profile_id, department_id, shift_id, full_name, designation, employment_type, joined_on, exited_on, status, credential_expires_on, source_application_id").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(200),
    admin.from("job_applications").select("id, reference_code, applicant_name, status, vacancy_id").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
    admin.from("staff_attendance_entries").select("id, employee_id, work_date, status, correction_reason").eq("school_id", guard.schoolId).order("work_date", { ascending: false }).limit(200),
    admin.from("teacher_leave_requests").select("id, teacher_profile_id, starts_on, ends_on, reason, status, reviewed_by, reviewed_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(100),
    admin.from("staff_exit_checklists").select("id, employee_id, exit_reason, effective_on, status, open_classes_count, open_loans_count, open_assets_count, open_cases_count, open_approvals_count, access_revoked_at").eq("school_id", guard.schoolId).order("created_at", { ascending: false }).limit(50),
  ]);

  return privateJson(
    {
      success: true,
      requestId: guard.requestId,
      departmentEnabled: enabled,
      departments: deptsR.data ?? [],
      shifts: shiftsR.data ?? [],
      employees: empR.data ?? [],
      applications: appsR.data ?? [],
      attendance: attR.data ?? [],
      leaveRequests: leavesR.data ?? [],
      exitChecklists: exitsR.data ?? [],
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
    const { data, error } = await admin
      .from("employees")
      .insert({
        school_id: guard.schoolId,
        employee_no: body?.employeeNo ? String(body.employeeNo).trim() : makeDeptRef("EMP"),
        source_application_id: sourceAppId,
        full_name: String(body?.fullName || "").trim(),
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
      await admin.from("job_applications").update({ status: "hired", reviewed_by: guard.profileId }).eq("id", sourceAppId).eq("school_id", guard.schoolId);
    }
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "hr.employee_created", entityType: "employee", entityId: data.id, details: { fromApplication: Boolean(sourceAppId) } });
    return privateJson({ success: true, idempotent: false, requestId: guard.requestId, employee: data }, 201, guard.requestId, guard.routeCtx);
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

    // Sync approved leave to staff attendance entry if employee linked
    if (decision === "approved") {
      const { data: emp } = await admin.from("employees").select("id").eq("school_id", guard.schoolId).eq("profile_id", leave.teacher_profile_id).maybeSingle();
      if (emp) {
        await admin.from("staff_attendance_entries").upsert(
          {
            school_id: guard.schoolId,
            employee_id: emp.id,
            work_date: leave.starts_on,
            status: "leave",
            source_leave_id: leave.id,
            recorded_by: guard.profileId,
            approved_by: guard.profileId,
          },
          { onConflict: "school_id,employee_id,work_date" }
        );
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

    const [loansR, assetsR, casesR, approvalsR, classesR] = emp.profile_id
      ? await Promise.all([
          admin.from("library_loans").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("borrower_profile_id", emp.profile_id).is("returned_at", null).in("status", ["issued", "overdue", "lost"]),
          admin.from("inventory_assets").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("custodian_profile_id", emp.profile_id).eq("status", "issued"),
          admin.from("family_cases").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("assigned_to", emp.profile_id).in("status", ["open", "in_progress", "escalated"]),
          admin.from("approval_requests").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("requester_profile_id", emp.profile_id).eq("status", "pending"),
          admin.from("teaching_assignments").select("id", { count: "exact", head: true }).eq("school_id", guard.schoolId).eq("profile_id", emp.profile_id).eq("status", "active"),
        ])
      : [{ count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }];

    if (action === "initiate_exit") {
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

    // Complete exit: end staff memberships ONLY (keeps independent guardian/other-school rights intact!)
    const nowIso = new Date().toISOString();
    if (emp.profile_id) {
      await admin
        .from("memberships")
        .update({ status: "revoked", valid_to: nowIso.slice(0, 10) })
        .eq("school_id", guard.schoolId)
        .eq("profile_id", emp.profile_id)
        .eq("status", "active");
    }
    await admin.from("employees").update({ status: "exited", exited_on: nowIso.slice(0, 10), version: emp.version + 1 }).eq("id", emp.id);
    const { data: updCl } = await admin
      .from("staff_exit_checklists")
      .update({
        status: "completed",
        access_revoked_at: nowIso,
        completed_by: guard.profileId,
        completed_at: nowIso,
        open_loans_count: loansR.count ?? 0,
        open_assets_count: assetsR.count ?? 0,
        open_cases_count: casesR.count ?? 0,
        open_approvals_count: approvalsR.count ?? 0,
        open_classes_count: classesR.count ?? 0,
      })
      .eq("school_id", guard.schoolId)
      .eq("employee_id", emp.id)
      .eq("status", "in_progress")
      .select("*").maybeSingle();
    await writeAuditEvent(admin, { schoolId: guard.schoolId, actorProfileId: guard.profileId, action: "hr.exit_completed", entityType: "employee", entityId: emp.id });
    return privateJson({ success: true, requestId: guard.requestId, checklist: updCl }, 200, guard.requestId, guard.routeCtx);
  }

  return privateJson(errorEnvelope({ code: "INVALID_ACTION", message: "Unsupported HR action.", requestId: guard.requestId }), 422, guard.requestId, guard.routeCtx);
}
