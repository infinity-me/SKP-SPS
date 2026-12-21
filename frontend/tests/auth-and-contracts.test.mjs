import test from "node:test";
import assert from "node:assert/strict";
import schoolBot from "../../packages/school-bot/src/index.js";

// Import pure TypeScript helpers directly under Node 24 native strip-types.
import {
  ALL_ROLE_CODES,
  isGuardianLinkActive,
  isMembershipDateActive,
  isMfaRequiredForRoles,
  isStaffRoles,
  resolveDashboardRoute,
} from "../src/lib/auth/roles.ts";
import {
  CONFIRMED_SCHOOL_INFO,
  buildFormattedAddress,
  getUnpublishedSchoolFallback,
  isSafeInternalPath,
} from "../src/lib/school.ts";

test("confirmed school identity matches owner directive verbatim", () => {
  assert.equal(CONFIRMED_SCHOOL_INFO.schoolName, "SKP Sainik Public School");
  assert.equal(CONFIRMED_SCHOOL_INFO.village, "Manihari");
  assert.equal(CONFIRMED_SCHOOL_INFO.road, "Deoria Road");
  assert.equal(CONFIRMED_SCHOOL_INFO.blockCity, "Salempur");
  assert.equal(CONFIRMED_SCHOOL_INFO.district, "Deoria");
  assert.equal(CONFIRMED_SCHOOL_INFO.state, "Uttar Pradesh");
  assert.equal(CONFIRMED_SCHOOL_INFO.pinCode, "274509");
  assert.equal(CONFIRMED_SCHOOL_INFO.country, "India");

  const fallback = getUnpublishedSchoolFallback();
  assert.equal(fallback.publishedRowPresent, false);
  // Unconfirmed details MUST stay null (never fabricated!)
  assert.equal(fallback.phone, null);
  assert.equal(fallback.email, null);
  assert.equal(fallback.principalName, null);
  assert.equal(fallback.affiliationCode, null);

  assert.equal(
    buildFormattedAddress(CONFIRMED_SCHOOL_INFO),
    "Vill: Manihari, Deoria Road, Salempur, Dist: Deoria, Uttar Pradesh, 274509, India"
  );
});

test("all required school roles resolve deterministically to live routes", () => {
  for (const required of [
    "admin",
    "principal",
    "director",
    "accountant",
    "receptionist",
    "academic_coordinator",
    "teacher",
    "student",
    "guardian",
    "hr",
    "librarian",
    "transport_manager",
  ]) {
    assert.ok(ALL_ROLE_CODES.includes(required), `Missing role: ${required}`);
    const resolved = resolveDashboardRoute([required]);
    assert.ok(resolved.currentRoute.startsWith("/"), `Invalid route for ${required}`);
    assert.ok(resolved.targetRoute.startsWith("/"), `Invalid target for ${required}`);
  }

  assert.equal(resolveDashboardRoute(["teacher"]).currentRoute, "/teacher");
  assert.equal(resolveDashboardRoute(["student"]).currentRoute, "/student");
  assert.equal(resolveDashboardRoute(["guardian"]).targetRoute, "/parent");
  assert.equal(resolveDashboardRoute(["principal"]).targetRoute, "/management");
  assert.equal(resolveDashboardRoute(["accountant"]).targetRoute, "/staff/finance");
  assert.equal(resolveDashboardRoute([]).currentRoute, "/dashboard");
});

test("MFA requirement applies to sensitive staff roles and not students/guardians", () => {
  assert.equal(isMfaRequiredForRoles(["admin"]), true);
  assert.equal(isMfaRequiredForRoles(["principal"]), true);
  assert.equal(isMfaRequiredForRoles(["accountant"]), true);
  assert.equal(isMfaRequiredForRoles(["student"]), false);
  assert.equal(isMfaRequiredForRoles(["guardian"]), false);
  assert.equal(isMfaRequiredForRoles(["guardian", "accountant"]), true);
  assert.equal(isStaffRoles(["student"]), false);
  assert.equal(isStaffRoles(["guardian"]), false);
  assert.equal(isStaffRoles(["librarian"]), true);
});

test("membership date validity and guardian revocation enforced strictly", () => {
  assert.equal(isMembershipDateActive("2026-04-01", "2027-03-31", "2026-12-20"), true);
  assert.equal(isMembershipDateActive("2027-04-01", null, "2026-12-20"), false);
  assert.equal(isMembershipDateActive("2025-04-01", "2026-03-31", "2026-12-20"), false);

  assert.equal(
    isGuardianLinkActive({ starts_at: "2026-01-01", ends_at: null, revoked_at: null }, "2026-12-20"),
    true
  );
  assert.equal(
    isGuardianLinkActive(
      { starts_at: "2026-01-01", ends_at: null, revoked_at: "2026-12-10T00:00:00Z" },
      "2026-12-20"
    ),
    false
  );
  assert.equal(
    isGuardianLinkActive({ starts_at: "2026-01-01", ends_at: "2026-11-30", revoked_at: null }, "2026-12-20"),
    false
  );
});

test("safe internal redirect validator blocks open redirects", () => {
  assert.equal(isSafeInternalPath("/dashboard"), true);
  assert.equal(isSafeInternalPath("/auth/activate?step=1"), true);
  assert.equal(isSafeInternalPath("//evil.com"), false);
  assert.equal(isSafeInternalPath("https://evil.com/phish"), false);
  assert.equal(isSafeInternalPath("/\\evil.com"), false);
  assert.equal(isSafeInternalPath("javascript:alert(1)"), false);
  assert.equal(isSafeInternalPath(null), false);
});

test("chatbot with Supabase-like empty/unavailable context stays honest (EN/HI/Hinglish)", () => {
  const en = schoolBot.respond({
    message: "is school open tomorrow?",
    channel: "public",
    context: {
      contact: {
        schoolName: CONFIRMED_SCHOOL_INFO.schoolName,
        address: CONFIRMED_SCHOOL_INFO.formattedAddress,
      },
      calendarEvents: null,
      notices: [],
      feeStructures: [],
      botRules: [],
    },
    now: new Date("2026-12-20T06:00:00Z"),
  });
  assert.match(en.text, /cannot confirm/i);
  assert.equal(en.handoffSuggested, true);

  const hinglish = schoolBot.respond({
    message: "kal school khula hai?",
    channel: "public",
    context: {
      contact: { schoolName: CONFIRMED_SCHOOL_INFO.schoolName, address: CONFIRMED_SCHOOL_INFO.formattedAddress },
      calendarEvents: null,
    },
    now: new Date("2026-12-20T06:00:00Z"),
  });
  assert.match(hinglish.text, /cannot confirm|confirm nahi ho sakta/i);

  const privateQuery = schoolBot.respond({
    message: "show my child fee dues",
    channel: "public",
    context: { calendarEvents: null },
  });
  assert.match(privateQuery.text, /log in|sign in/i);
});
