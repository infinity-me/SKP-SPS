"use client"

import Link from "next/link"
import { ShieldCheck, Landmark, ArrowRight, FileCheck2 } from "lucide-react"

export default function PayFeesPage() {
    return (
        <div className="min-h-screen bg-slate-50 pt-32 pb-20 px-6">
            <div className="max-w-3xl mx-auto space-y-8">
                <div className="text-center space-y-3">
                    <p className="text-gold-500 font-bold uppercase tracking-[0.25em] text-xs">Official Fee Desk</p>
                    <h1 className="text-3xl md:text-4xl font-heading font-black text-primary tracking-tight">
                        School-Controlled Fee Verification
                    </h1>
                    <p className="text-slate-600 max-w-xl mx-auto text-sm leading-relaxed">
                        To protect student privacy and ensure accurate accounting, public fee lookup by admission number and simulated online checkout have been disabled.
                    </p>
                </div>

                <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-8 md:p-10 space-y-6">
                    <h2 className="text-lg font-heading font-bold text-primary">How Fee Payments Work</h2>
                    <div className="space-y-4 text-sm text-slate-700">
                        <div className="flex gap-4">
                            <ShieldCheck className="text-primary shrink-0 mt-0.5" size={20} />
                            <div>
                                <p className="font-bold text-primary">1. Sign in to view authorised dues</p>
                                <p className="text-slate-500">Only verified students and authorised guardians can access personal fee accounts.</p>
                            </div>
                        </div>
                        <div className="flex gap-4">
                            <Landmark className="text-primary shrink-0 mt-0.5" size={20} />
                            <div>
                                <p className="font-bold text-primary">2. Transfer directly to the school&apos;s approved bank account</p>
                                <p className="text-slate-500">Use the school office&apos;s verified bank/UPI destination. Never share OTP, UPI PIN, or card credentials.</p>
                            </div>
                        </div>
                        <div className="flex gap-4">
                            <FileCheck2 className="text-primary shrink-0 mt-0.5" size={20} />
                            <div>
                                <p className="font-bold text-primary">3. Receipt issued after bank confirmation</p>
                                <p className="text-slate-500">Your balance updates only after accounts verifies the settled bank credit. A numbered receipt is then made available in your portal.</p>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-3 pt-4 border-t border-slate-100">
                        <Link
                            href="/login"
                            className="inline-flex items-center gap-2 px-6 py-3 bg-primary text-white rounded-xl font-bold text-sm hover:opacity-90 transition-opacity"
                        >
                            Sign In to Family Portal <ArrowRight size={16} />
                        </Link>
                        <Link
                            href="/fees"
                            className="inline-flex items-center gap-2 px-6 py-3 border border-slate-200 text-primary rounded-xl font-bold text-sm hover:bg-slate-50 transition-colors"
                        >
                            View Published Fee Schedule
                        </Link>
                        <Link
                            href="/contact"
                            className="inline-flex items-center gap-2 px-6 py-3 border border-slate-200 text-slate-600 rounded-xl font-bold text-sm hover:bg-slate-50 transition-colors"
                        >
                            Contact Accounts Office
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    )
}
