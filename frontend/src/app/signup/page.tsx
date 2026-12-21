import Link from "next/link";
import { ShieldCheck, ArrowLeft, MailCheck } from "lucide-react";
import { CONFIRMED_SCHOOL_INFO } from "@/lib/school";

/**
 * Public role-based self-registration is intentionally disabled (03-SECURITY.md / 09-FAMILY-ACCESS.md).
 * Student, guardian, teacher, and staff accounts are issued strictly via verified school invitation.
 */
export default function SignupDisabledPage() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl shadow-sm p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <ShieldCheck size={20} />
          </div>
          <div>
            <h1 className="text-xl font-heading font-bold text-primary">
              Invitation-Only Accounts
            </h1>
            <p className="text-xs text-slate-500">{CONFIRMED_SCHOOL_INFO.schoolName}</p>
          </div>
        </div>

        <p className="text-sm text-slate-700 leading-relaxed">
          For student privacy and school security, public self-registration is disabled. Student,
          parent/guardian, teacher, and staff accounts are provisioned by the school office after
          identity verification.
        </p>

        <div className="space-y-3 text-sm">
          <Link
            href="/auth/activate"
            className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 font-semibold text-primary"
          >
            <MailCheck size={18} />
            Activate an account from your school invitation link
          </Link>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <Link
              href="/admission"
              className="text-center py-2.5 px-4 rounded-xl bg-primary text-white font-semibold hover:bg-navy-800"
            >
              Admission Enquiry
            </Link>
            <Link
              href="/apply-teacher"
              className="text-center py-2.5 px-4 rounded-xl border border-slate-200 text-primary font-semibold hover:bg-slate-50"
            >
              Teacher Application
            </Link>
          </div>
        </div>

        <p className="text-xs text-slate-500 border-t border-slate-100 pt-4">
          {CONFIRMED_SCHOOL_INFO.formattedAddress}
        </p>

        <Link
          href="/login"
          className="inline-flex items-center gap-2 text-xs font-bold text-primary hover:underline"
        >
          <ArrowLeft size={14} />
          Back to Sign In
        </Link>
      </div>
    </div>
  );
}
