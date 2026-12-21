"use client"

import { useState, useEffect } from "react"
import { authService, studentService } from "@/lib/api"
import { Users, AlertCircle } from "lucide-react"

export default function TeacherDashboard() {
    const [students, setStudents] = useState<any[]>([])
    const [user, setUser] = useState<any>(null)
    const [isLoading, setIsLoading] = useState(true)
    const [error, setError] = useState("")

    useEffect(() => {
        let active = true
        const fetchData = async () => {
            try {
                const [profileRes, stuRes] = await Promise.all([
                    authService.getProfile(),
                    studentService.getAll(),
                ])
                if (!active) return
                setUser(profileRes.user)
                setStudents(stuRes.data?.data || [])
            } catch (err: any) {
                if (active) setError(err?.response?.data?.message || "Failed to load teacher dashboard.")
            } finally {
                if (active) setIsLoading(false)
            }
        }
        fetchData()
        return () => { active = false }
    }, [])

    if (isLoading) return <div className="p-8 text-sm text-slate-500">Loading teacher console…</div>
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
                <h1 className="text-2xl font-heading font-black text-primary tracking-tight">Teacher Console</h1>
                <p className="text-muted-foreground text-sm">
                    {user?.name || "Authenticated Staff"}
                    {user?.teacherProfile?.designation ? ` • ${user.teacherProfile.designation}` : ""}
                </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
                    <div className="flex items-center justify-between mb-2">
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Active Student Records</p>
                        <Users size={18} className="text-blue-500" />
                    </div>
                    <p className="text-3xl font-heading font-black text-primary">{students.length}</p>
                    <p className="text-xs text-slate-400 mt-1">Assignment-scoped class views arrive in Phase 5.</p>
                </div>
                <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Attendance & Marks Entry</p>
                    <p className="text-sm text-slate-600 mt-2">
                        Sample charts and simulated attendance buttons have been removed. Real scheduled register drafting, finalisation, and subject marks submission roll out in Phase 5.
                    </p>
                </div>
            </div>
        </div>
    )
}
