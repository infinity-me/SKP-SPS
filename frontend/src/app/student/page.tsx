"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { authService, feeService, circularService } from "@/lib/api"
import { CreditCard, Bell, ArrowRight, FileCheck, AlertCircle } from "lucide-react"

export default function StudentDashboard() {
    const [fees, setFees] = useState<any[]>([])
    const [circulars, setCirculars] = useState<any[]>([])
    const [user, setUser] = useState<any>(null)
    const [isLoading, setIsLoading] = useState(true)
    const [error, setError] = useState("")

    useEffect(() => {
        let active = true
        const fetchData = async () => {
            try {
                // Always resolve current user from server and join using studentProfile.id (NOT User.id!)
                const profileRes = await authService.getProfile()
                const u = profileRes.user
                if (!active) return
                setUser(u)

                const studentProfileId = u?.studentProfile?.id
                const [feeRes, circRes] = await Promise.all([
                    studentProfileId ? feeService.getForStudent(studentProfileId) : Promise.resolve({ data: { data: [] } }),
                    circularService.getAll(),
                ])
                if (!active) return
                setFees(feeRes.data?.data || [])
                setCirculars((circRes.data?.data || []).slice(0, 5))
            } catch (err: any) {
                if (active) setError(err?.response?.data?.message || "Failed to load student overview.")
            } finally {
                if (active) setIsLoading(false)
            }
        }
        fetchData()
        return () => { active = false }
    }, [])

    const pendingFees = fees.filter((f: any) => f.status === 'pending')
    const totalPending = pendingFees.reduce((acc: number, f: any) => acc + (f.amount || 0), 0)

    if (isLoading) {
        return <div className="p-8 text-sm text-slate-500">Loading your student overview…</div>
    }

    if (error) {
        return (
            <div className="p-6 bg-red-50 border border-red-100 rounded-2xl text-red-700 flex items-center gap-3 text-sm">
                <AlertCircle size={18} /> {error}
            </div>
        )
    }

    return (
        <div className="space-y-8 pb-12">
            <div>
                <h1 className="text-2xl font-heading font-black text-primary tracking-tight">Student Overview</h1>
                <p className="text-muted-foreground text-sm">
                    Welcome back{user?.name ? `, ${user.name}` : ""}.
                    {user?.studentProfile ? ` ${user.studentProfile.class} – Section ${user.studentProfile.section} · Adm. No. ${user.studentProfile.admissionNo}` : ""}
                </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
                    <p className="text-[10px] uppercase font-black tracking-widest text-slate-400">Attendance</p>
                    <p className="text-lg font-heading font-bold text-primary mt-2">Not published yet</p>
                    <p className="text-xs text-slate-400 mt-1">Available once class registers are finalised in Phase 5.</p>
                </div>
                <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
                    <div className="flex items-center justify-between mb-2">
                        <p className="text-[10px] uppercase font-black tracking-widest text-slate-400">Results</p>
                        <FileCheck size={16} className="text-gold-500" />
                    </div>
                    <Link href="/student/results" className="text-sm font-bold text-primary hover:underline inline-flex items-center gap-1">
                        View Published Results <ArrowRight size={14} />
                    </Link>
                </div>
                <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
                    <div className="flex items-center justify-between mb-2">
                        <p className="text-[10px] uppercase font-black tracking-widest text-slate-400">Pending Fees</p>
                        <CreditCard size={16} className="text-red-500" />
                    </div>
                    <p className="text-2xl font-heading font-black text-primary">₹{totalPending.toLocaleString('en-IN')}</p>
                    <p className="text-xs text-slate-400 mt-1">
                        {pendingFees.length > 0 ? `${pendingFees.length} pending item(s)` : "No pending items in current ledger"}
                    </p>
                    <Link href="/student/fees" className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
                        Open Fees & Receipts <ArrowRight size={13} />
                    </Link>
                </div>
            </div>

            <div className="bg-primary p-8 rounded-3xl shadow-xl shadow-primary/20 text-white">
                <div className="flex items-center gap-3 mb-4">
                    <Bell size={20} className="text-gold-500" />
                    <h2 className="text-lg font-heading font-bold">Latest Circulars</h2>
                </div>
                {circulars.length === 0 ? (
                    <p className="text-white/70 text-sm">No circulars published right now.</p>
                ) : (
                    <div className="space-y-4">
                        {circulars.map((c: any) => (
                            <div key={c.id} className="border-b border-white/10 pb-3 last:border-b-0">
                                <p className="font-bold text-sm">{c.title}</p>
                                <p className="text-xs text-white/70 mt-1">{c.description}</p>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    )
}
