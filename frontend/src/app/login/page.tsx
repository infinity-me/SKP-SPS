"use client";

import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { LogIn, Mail, Lock, ShieldCheck, ArrowLeft } from "lucide-react";
import { CONFIRMED_SCHOOL_INFO, isSafeInternalPath } from "@/lib/school";
import { broadcastAuthStateChange } from "@/lib/auth/notify-tabs";

const REASON_MESSAGES: Record<string, string> = {
  auth_unconfigured:
    "Sign-in is not configured in this environment yet. Please contact the school administrator.",
  invalid_or_expired_link:
    "That activation or recovery link is invalid or expired. Request a new link or visit the school office.",
  session_expired: "Your session has expired. Please sign in again.",
};

function LoginForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const reason = searchParams.get("reason");
  const nextRaw = searchParams.get("next");
  const safeNext = isSafeInternalPath(nextRaw) ? nextRaw : null;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(
    reason && REASON_MESSAGES[reason] ? REASON_MESSAGES[reason] : ""
  );

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      });

      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        dashboardRoute?: string;
        mfa?: { mfaRequired?: boolean; satisfied?: boolean };
      } | null;

      if (!res.ok || !data?.success) {
        setError(data?.message || "Invalid email or password. Please check your credentials and try again.");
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
          <span className="uppercase tracking-[0.2em] font-bold">Invitation-Based Access</span>
          <ShieldCheck size={16} />
        </div>
      </div>

      <div className="flex-grow flex items-center justify-center p-8 md:p-12 lg:p-24 relative">
        <Link href="/" className="absolute top-6 left-6 flex items-center gap-2 text-sm font-bold text-slate-500 hover:text-primary transition-colors">
          <ArrowLeft size={16} />
          Back to Home
        </Link>

        <div className="w-full max-w-sm space-y-8">
          <div className="space-y-2">
            <h1 className="text-3xl font-heading font-black text-primary tracking-tight">Sign In</h1>
            <p className="text-sm text-muted-foreground">
              Your session is protected automatically. Your role is assigned by the school.
            </p>
          </div>

          <form className="space-y-5" onSubmit={handleLogin}>
            {error && (
              <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-semibold">
                {error}
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="login-email" className="text-[10px] font-black text-slate-500 uppercase tracking-widest px-1">
                Email Address
              </label>
              <div className="relative">
                <Mail size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@skpsps.in"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 pl-12 pr-4 text-primary outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary/40 focus:bg-white transition-all"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between items-center px-1">
                <label htmlFor="login-password" className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                  Password
                </label>
                <Link href="/auth/forgot-password" className="text-xs font-semibold text-primary hover:underline">
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <Lock size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-password"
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
              disabled={isLoading}
              className="w-full py-3.5 bg-primary text-white rounded-xl font-bold hover:bg-navy-800 transition-all shadow-lg shadow-primary/20 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <LogIn size={18} />
              {isLoading ? "Signing in..." : "Sign In"}
            </button>
          </form>

          <div className="space-y-3 text-center text-xs text-slate-600 pt-2 border-t border-slate-100">
            <p>
              Received a school invitation?{" "}
              <Link href="/auth/activate" className="text-primary font-bold hover:underline">
                Activate Account
              </Link>
            </p>
            <p>
              Prospective families can{" "}
              <Link href="/admission" className="text-primary font-bold hover:underline">
                apply for admission
              </Link>{" "}
              without creating an account. Educators can{" "}
              <Link href="/apply-teacher" className="text-primary font-bold hover:underline">
                submit an application
              </Link>
              .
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
