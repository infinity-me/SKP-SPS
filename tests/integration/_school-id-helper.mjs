#!/usr/bin/env node
/**
 * Shared E2E helper for SKP School OS 2.0 Section 1A School-ID Sign-In.
 * - Students MUST sign in with Registration Number (`public.login_identifiers`, category='student')
 *   via `POST /api/v1/auth/school-id-login`.
 * - Teaching & non-teaching staff MUST sign in with Teacher ID (`public.login_identifiers`, category='staff')
 *   via `POST /api/v1/auth/school-id-login`.
 * - Guardians & Administrators continue using email + password via `POST /api/v1/auth/login`.
 *
 * Strictly for isolated synthetic tests! Never logs passwords, tokens, or emails.
 */
import crypto from "node:crypto";

export async function ensureSchoolLoginId(admin, { schoolId, profileId, category, identifier, sourceKind = null, hasPersonalEmail = true }) {
  const norm = String(identifier).trim().toUpperCase();
  const { data: existing } = await admin
    .from("login_identifiers")
    .select("id, identifier_raw, identifier_norm")
    .eq("school_id", schoolId)
    .eq("profile_id", profileId)
    .eq("category", category)
    .eq("status", "active")
    .maybeSingle();
  if (existing) {
    return existing.identifier_raw;
  }
  const src = sourceKind || (category === "student" ? "student_admission_no" : "employee_no");
  const { data, error } = await admin
    .from("login_identifiers")
    .insert({
      school_id: schoolId,
      profile_id: profileId,
      category,
      identifier_raw: String(identifier).trim(),
      identifier_norm: norm,
      source_kind: src,
      has_personal_email: hasPersonalEmail,
      status: "active",
    })
    .select("identifier_raw")
    .single();
  if (error) {
    throw new Error(`ENSURE_LOGIN_ID_FAILED(${category}): ${error.message}`);
  }
  return data.identifier_raw;
}

export function syntheticSchoolId(category, seed = null) {
  const suf = (seed || crypto.randomBytes(3).toString("hex")).replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 6);
  return category === "student" ? `00${suf}` : `TCH-${suf}`;
}

export async function signInSchoolIdBearer(appUrl, { category, identifier, password, schoolCode = null }) {
  const body = { category, identifier, password, transport: "bearer" };
  if (schoolCode) body.schoolCode = schoolCode;
  const r = await fetch(`${appUrl}/api/v1/auth/school-id-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await r.json().catch(() => null);
  return { status: r.status, json, accessToken: json?.session?.accessToken || null, refreshToken: json?.session?.refreshToken || null };
}

export async function signInGuardianBearer(appUrl, { email, password }) {
  const r = await fetch(`${appUrl}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entry: "guardian", email, password, transport: "bearer" }),
  });
  const json = await r.json().catch(() => null);
  return { status: r.status, json, accessToken: json?.session?.accessToken || null, refreshToken: json?.session?.refreshToken || null };
}

/**
 * Resolves the appropriate login route & payload for cookie-jar E2E helpers based on a user's
 * DB roles (`admin` -> email, `guardian` -> email, `student` -> Registration Number, staff -> Teacher ID).
 */
export async function resolveAndLoginCookie(admin, appUrl, { email, password, jar, appReq, preferredEntry = null }) {
  // Look up active profile + memberships via auth email inside isolated local DB only
  const { data: listResp } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const authUser = (listResp?.users ?? []).find((u) => String(u.email || "").toLowerCase() === String(email).toLowerCase());
  if (!authUser) {
    return appReq("/api/v1/auth/login", { method: "POST", jar, body: { email, password } });
  }
  const { data: prof } = await admin.from("profiles").select("id, status").eq("auth_user_id", authUser.id).maybeSingle();
  if (!prof) {
    return appReq("/api/v1/auth/login", { method: "POST", jar, body: { email, password } });
  }
  const { data: mems } = await admin
    .from("memberships")
    .select("school_id, roles(code)")
    .eq("profile_id", prof.id)
    .eq("status", "active");
  const roles = (mems ?? []).map((m) => {
    const ro = Array.isArray(m.roles) ? m.roles[0] : m.roles;
    return { schoolId: m.school_id, roleCode: ro?.code || "" };
  });

  const hasAdmin = roles.some((r) => r.roleCode === "admin");
  const hasGuardian = roles.some((r) => r.roleCode === "guardian");
  const hasStudent = roles.some((r) => r.roleCode === "student");
  const staffRow = roles.find((r) => r.roleCode && !["admin", "guardian", "student"].includes(r.roleCode));

  if (preferredEntry === "admin" || (!preferredEntry && hasAdmin)) {
    return appReq("/api/v1/auth/login", { method: "POST", jar, body: { entry: "admin", email, password } });
  }
  if (preferredEntry === "guardian" || (!preferredEntry && hasGuardian && !staffRow && !hasStudent)) {
    return appReq("/api/v1/auth/login", { method: "POST", jar, body: { entry: "guardian", email, password } });
  }
  if (preferredEntry === "staff" || (!preferredEntry && staffRow)) {
    const targetSchool = (staffRow || roles[0]).schoolId;
    const tid = await ensureSchoolLoginId(admin, {
      schoolId: targetSchool,
      profileId: prof.id,
      category: "staff",
      identifier: syntheticSchoolId("staff", prof.id.replace(/-/g, "").slice(0, 6)),
    });
    return appReq("/api/v1/auth/school-id-login", {
      method: "POST",
      jar,
      body: { category: "staff", identifier: tid, password },
    });
  }
  if (preferredEntry === "student" || (!preferredEntry && hasStudent)) {
    const stuSchool = roles.find((r) => r.roleCode === "student").schoolId;
    const regNo = await ensureSchoolLoginId(admin, {
      schoolId: stuSchool,
      profileId: prof.id,
      category: "student",
      identifier: syntheticSchoolId("student", prof.id.replace(/-/g, "").slice(0, 6)),
    });
    return appReq("/api/v1/auth/school-id-login", {
      method: "POST",
      jar,
      body: { category: "student", identifier: regNo, password },
    });
  }
  return appReq("/api/v1/auth/login", { method: "POST", jar, body: { email, password } });
}
