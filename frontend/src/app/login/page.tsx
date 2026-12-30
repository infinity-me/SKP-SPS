"use client";

import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { LogIn, Mail, Lock, ShieldCheck, ArrowLeft, IdCard, User, Users, Briefcase } from "lucide-react";
import { CONFIRMED_SCHOOL_INFO, isSafeInternalPath } from "@/lib/school";
import { broadcastAuthStateChange } from "@/lib/auth/notify-tabs";

type LoginEntry = "student" | "staff" | "guardian" | "admin";

const REASON_MESSAGES: Record<string, string> = {
  auth_unconfigured:
    "Sign-in is not configured in this environment yet. / इस वातावरण में साइन इन कॉन्फ़िगर नहीं है।",
  invalid_or_expired_link:
    "That activation or recovery link is invalid or expired. / वह लिंक अमान्य या समाप्त हो चुका है।",
  session_expired: "Your session has expired. Please sign in again. / आपका सत्र समाप्त हो गया है।",
};

function LoginForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const reason = searchParams.get("reason");
  const nextRaw = searchParams.get("next");
  const initialEntryParam = (searchParams.get("entry") || "").toLowerCase();
  const initialEntry: LoginEntry =
    initialEntryParam === "admin"
      ? "admin"
      : initialEntryParam === "staff"
      ? "staff"
      : initialEntryParam === "guardian"
      ? "guardian"
      : "student";
  const safeNext = isSafeInternalPath(nextRaw) ? nextRaw : null;

  const [entry, setEntry] = useState<LoginEntry>(initialEntry);
  const [identifier, setIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(
    reason && REASON_MESSAGES[reason] ? REASON_MESSAGES[reason] : ""
  );

  // Reset all credential values, errors, and hints on entry switch!
  const switchEntry = (next: LoginEntry) => {
    setEntry(next);
    setIdentifier("");
    setEmail("");
    setPassword("");
    setError("");
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const isSchoolId = entry === "student" || entry === "staff";
    if (isSchoolId) {
      const cleanId = identifier.trim();
      if (!cleanId) {
        setError(
          entry === "student"
            ? "Enter your Registration Number. / अपनी पंजीकरण संख्या दर्ज करें।"
            : "Enter your Teacher ID. / अपनी शिक्षक आईडी दर्ज करें।"
        );
        return;
      }
      if (cleanId.includes("@")) {
        setError(
          entry === "student"
            ? "Email is not accepted for students. Use your Registration Number. / छात्रों के लिए ईमेल मान्य नहीं है; पंजीकरण संख्या दर्ज करें।"
            : "Email is not accepted for staff. Use your Teacher ID. / स्टाफ़ के लिए ईमेल मान्य नहीं है; शिक्षक आईडी दर्ज करें।"
        );
        return;
      }
    } else if (!email.trim().includes("@")) {
      setError("Enter a valid email address. / सही ईमेल पता दर्ज करें।");
      return;
    }

    setIsLoading(true);
    try {
      const res = isSchoolId
        ? await fetch("/api/v1/auth/school-id-login", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              category: entry,
              identifier: identifier.trim(),
              password,
              transport: "cookie",
            }),
          })
        : await fetch("/api/v1/auth/login", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              entry,
              email: email.trim().toLowerCase(),
              password,
              transport: "cookie",
            }),
          });

      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        dashboardRoute?: string;
        mfa?: { mfaRequired?: boolean; satisfied?: boolean };
      } | null;

      if (!res.ok || !data?.success) {
        setError(
          data?.message ||
            (entry === "student"
              ? "Invalid Registration Number or password. / गलत पंजीकरण संख्या या पासवर्ड।"
              : entry === "staff"
              ? "Invalid Teacher ID or password. / गलत शिक्षक आईडी या पासवर्ड।"
              : "Invalid email or password. / गलत ईमेल या पासवर्ड।")
        );
        return;
      }

      broadcastAuthStateChange("login");

      if (data.mfa?.mfaRequired && !data.mfa?.satisfied) {
        router.replace(`/auth/mfa${safeNext ? `?next=${encodeURIComponent(safeNext)}` : ""}`);
        return;
      }

      router.replace(safeNext || data.dashboardRoute || "/dashboard");
    } catch {
      setError("A network error occurred while signing in. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const entryChoices: Array<{ id: LoginEntry; label: string; icon: React.ReactNode }> = [
    { id: "student", label: "Student", icon: <User size={15} /> },
    { id: "guardian", label: "Parent / Guardian", icon: <Users size={15} /> },
    { id: "staff", label: "Teacher / Staff", icon: <Briefcase size={15} /> },
    { id: "admin", label: "Admin", icon: <ShieldCheck size={15} /> },
  ];

  const isSchoolId = entry === "student" || entry === "staff";

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-white overflow-hidden">
      <div className="hidden md:flex w-1/2 bg-[#183451] relative items-center justify-center p-12">
        <picture className="absolute inset-0 z-0 opacity-35">
          <source media="(min-width: 768px)" srcSet="/images/campus-front-768.webp 768w, /images/campus-front-1280.webp 1280w" sizes="50vw" />
          <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" alt="" className="h-full w-full object-cover" />
        </picture>
        <div className="absolute inset-0 z-0 bg-gradient-to-t from-[#183451] via-[#183451]/60 to-transparent" />
        <div className="relative z-10 text-center max-w-md">
          <div className="w-24 h-24 mx-auto mb-8 flex items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo-transparent.svg?v=3" alt="SKP Sainik Public School crest" width={96} height={96} className="w-24 h-24 object-contain drop-shadow-xl" />
          </div>
          <h2 className="text-4xl font-heading font-black text-white mb-4 tracking-tight">
            SKP SAINIK <br />
            <span className="text-gold-500">PUBLIC SCHOOL</span>
          </h2>
          <p className="text-white/70 text-sm leading-relaxed">{CONFIRMED_SCHOOL_INFO.formattedAddress}</p>
        </div>
        <div className="absolute bottom-12 left-12 right-12 flex justify-between items-center text-white/40 text-xs">
          <span className="uppercase tracking-[0.2em] font-bold">School-Issued Identity Access</span>
          <ShieldCheck size={16} />
        </div>
      </div>

      <div className="flex-grow flex items-center justify-center p-6 md:p-12 lg:p-20 relative">
        <Link href="/" className="absolute top-6 left-6 flex items-center gap-2 text-sm font-bold text-slate-500 hover:text-primary transition-colors">
          <ArrowLeft size={16} />
          Back to Home
        </Link>

        <div className="w-full max-w-md space-y-6">
          <div className="space-y-2">
            <h1 className="text-3xl font-heading font-black text-primary tracking-tight">
              {entry === "admin" ? "Administrator Sign In" : "Sign In / साइन इन"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {entry === "student"
                ? "Students sign in with Registration Number and password. / छात्र पंजीकरण संख्या से लॉग इन करें।"
                : entry === "staff"
                ? "Teachers and staff sign in with Teacher ID and password (MFA preserved). / शिक्षक एवं स्टाफ़ शिक्षक आईडी से लॉग इन करें।"
                : entry === "guardian"
                ? "Parents/guardians sign in with their verified email. A child's ID never logs in a guardian."
                : "Dedicated administrator portal with two-factor authenticator (MFA) verification."}
            </p>
          </div>

          <div role="tablist" aria-label="Sign-in role entry" className="grid grid-cols-2 gap-2">
            {entryChoices.map((choice) => (
              <button
                key={choice.id}
                type="button"
                role="tab"
                aria-selected={entry === choice.id}
                data-testid={`login-entry-${choice.id}`}
                onClick={() => switchEntry(choice.id)}
                className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-bold transition-all ${
                  entry === choice.id
                    ? "bg-primary text-white border-primary shadow-sm"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:border-primary/40"
                }`}
              >
                {choice.icon}
                {choice.label}
              </button>
            ))}
          </div>

          <form className="space-y-5" onSubmit={handleLogin} noValidate>
            {error && (
              <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-semibold">
                {error}
              </div>
            )}

            {isSchoolId ? (
              <div className="space-y-2">
                <label htmlFor="login-school-id" className="text-[10px] font-black text-slate-500 uppercase tracking-widest px-1 block">
                  {entry === "student" ? "Registration Number / पंजीकरण संख्या" : "Teacher ID / शिक्षक आईडी"}
                </label>
                <div className="relative">
                  <IdCard size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-school-id"
                    name="username"
                    type="text"
                    inputMode="text"
                    autoComplete="username"
                    autoCapitalize="characters"
                    spellCheck={false}
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={entry === "student" ? "e.g. 000123 / REG-2026-01" : "e.g. TCH-0042 / EMP007"}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 pl-12 pr-4 text-primary outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary/40 focus:bg-white transition-all"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <label htmlFor="login-email" className="text-[10px] font-black text-slate-500 uppercase tracking-widest px-1 block">
                  {entry === "admin" ? "Administrator Email" : "Guardian Email Address / अभिभावक ईमेल"}
                </label>
                <div className="relative">
                  <Mail size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-email"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={entry === "admin" ? "admin@skpsps.in" : "parent@example.com"}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 pl-12 pr-4 text-primary outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary/40 focus:bg-white transition-all"
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex justify-between items-center px-1">
                <label htmlFor="login-password" className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                  Password / पासवर्ड
                </label>
                {isSchoolId ? (
                  <Link href="/auth/recover-id" className="text-xs font-semibold text-primary hover:underline">
                    Office recovery code?
                  </Link>
                ) : (
                  <Link href="/auth/forgot-password" className="text-xs font-semibold text-primary hover:underline">
                    Forgot password?
                  </Link>
                )}
              </div>
              <div className="relative">
                <Lock size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-password"
                  name="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 pl-12 pr-4 text-primary outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary/40 focus:bg-white transition-all"
                />
              </div>
            </div>

            <button
              type="submit"
              data-testid="login-submit"
              disabled={isLoading}
              className="w-full py-3.5 bg-primary text-white rounded-xl font-bold hover:bg-navy-800 transition-all shadow-lg shadow-primary/20 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <LogIn size={18} />
              {isLoading ? "Signing in..." : "Sign In / साइन इन"}
            </button>
          </form>

          <div className="space-y-2 text-center text-xs text-slate-600 pt-2 border-t border-slate-100">
            <p>
              No personal email? Visit the school office for an in-person one-time recovery code and redeem it at{" "}
              <Link href="/auth/recover-id" className="text-primary font-bold hover:underline">
                School ID Recovery
              </Link>
              .
            </p>
            <p>
              Received a guardian/staff invitation?{" "}
              <Link href="/auth/activate" className="text-primary font-bold hover:underline">
                Activate Account
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-white">Loading...</div>}>
      <LoginForm />
    </Suspense>
  );
}
