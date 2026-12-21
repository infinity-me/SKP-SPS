"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { analyticsService, teacherApplicationService } from "@/lib/api"
import { Users, UserCheck, UserPlus, BadgeIndianRupee, TrendingUp, Bell, AlertCircle } from "lucide-react"

export default function AdminDashboard() {
    const [stats, setStats] = useState<any>(null)
    const [teacherAppCount, setTeacherAppCount] = useState<number | null>(null)
    const [isLoading, setIsLoading] = useState(true)
    const [error, setError] = useState("")

    useEffect(() => {
        let active = true
        const fetchData = async () => {
            try {
                const [analyticsRes, teaAppRes] = await Promise.all([
                    analyticsService.getStats(),
                    teacherApplicationService.getAll(),
                ])
                if (!active) return
                setStats(analyticsRes.data?.data || null)
                setTeacherAppCount((teaAppRes.data?.data || []).length)
            } catch (err: any) {
                if (active) setError(err?.response?.data?.message || "Failed to load dashboard metrics.")
            } finally {
                if (active) setIsLoading(false)
            }
        }
        fetchData()
        return () => { active = false }
    }, [])

    if (isLoading) return <div className="p-8 text-sm text-slate-500">Loading live metrics…</div>
    if (error) {
        return (
            <div className="p-6 bg-red-50 border border-red-100 rounded-2xl text-red-700 flex items-center gap-3 text-sm">
                <AlertCircle size={18} /> {error}
            </div>
        )
    }

    const cards = [
        { label: "Total Students", value: stats?.studentCount ?? "—", icon: <Users className="text-blue-500" /> },
        { label: "Active Teachers", value: stats?.teacherCount ?? "—", icon: <UserCheck className="text-green-500" /> },
        { label: "Posted Fee Total (Legacy)", value: typeof stats?.totalRevenue === "number" ? `₹${stats.totalRevenue.toLocaleString("en-IN")}` : "—", icon: <BadgeIndianRupee className="text-gold-500" /> },
        { label: "Pending Fee Total (Legacy)", value: typeof stats?.pendingFees === "number" ? `₹${stats.pendingFees.toLocaleString("en-IN")}` : "—", icon: <TrendingUp className="text-red-500" /> },
        { label: "Teacher Applications", value: teacherAppCount ?? "—", icon: <UserPlus className="text-indigo-500" /> },
    ]

    const recentAdmissions: any[] = stats?.recentAdmissions || []

    return (
        <div className="space-y-8 pb-12">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-heading font-black text-primary tracking-tight">System Overview</h1>
                    <p className="text-muted-foreground text-sm">Live database totals only (no placeholder trend charts).</p>
                </div>
                <div className="flex gap-3">
                    <Link href="/admin/notices" className="flex items-center gap-2 px-4 py-2 border border-slate-200 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-50 transition-all">
                        <Bell size={14} /> Notices
                    </Link>
                    <Link href="/admin/students" className="px-4 py-2 bg-primary text-white rounded-xl text-sm font-bold hover:opacity-90 transition-all">
                        Manage Students
                    </Link>
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {cards.map((stat) => (
                    <div key={stat.label} className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm">
                        <div className="p-3 bg-slate-50 rounded-xl w-fit mb-4">{stat.icon}</div>
                        <p className="text-slate-400 text-[10px] font-bold uppercase tracking-wider mb-1">{stat.label}</p>
                        <h3 className="text-2xl font-heading font-black text-primary">{stat.value}</h3>
                    </div>
                ))}
            </div>

            <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                    <h2 className="text-lg font-heading font-bold text-primary">Recent Admission Inquiries</h2>
                    <Link href="/admin/admissions" className="text-xs font-bold text-gold-500 uppercase tracking-widest hover:underline">
                        View All
                    </Link>
                </div>
                {recentAdmissions.length === 0 ? (
                    <p className="text-sm text-slate-500">No admission inquiries recorded yet.</p>
                ) : (
                    <div className="divide-y divide-slate-100">
                        {recentAdmissions.map((a: any) => (
                            <div key={a.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                                <div>
                                    <p className="font-bold text-primary">{a.firstName} {a.lastName}</p>
                                    <p className="text-xs text-slate-400">{a.classApplied} · {a.createdAt ? new Date(a.createdAt).toLocaleDateString("en-IN") : ""}</p>
                                </div>
                                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-slate-100 text-slate-600">{a.status}</span>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    )
}
