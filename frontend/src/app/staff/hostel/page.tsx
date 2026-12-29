"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface Bld { id: string; code: string; name: string }
interface Rm { id: string; building_id: string; building_name?: string; room_no: string; capacity: number }
interface Bed { id: string; room_id: string; room_no?: string; bed_code: string; status: string }
interface Alloc { id: string; student_name?: string; bed_code?: string; room_no?: string; monthly_fee_paise: number }
interface Pass { id: string; student_name?: string; status: string; reason_safe: string | null }
interface StudentRef { id: string; full_name: string; admission_no: string }

export default function HostelPage() {
  const { t } = useOfficeLocale();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [buildings, setBuildings] = useState<Bld[]>([]);
  const [rooms, setRooms] = useState<Rm[]>([]);
  const [beds, setBeds] = useState<Bed[]>([]);
  const [allocations, setAllocations] = useState<Alloc[]>([]);
  const [passes, setPasses] = useState<Pass[]>([]);
  const [students, setStudents] = useState<StudentRef[]>([]);

  const [bCode, setBCode] = useState("BH1");
  const [bName, setBName] = useState("");
  const [rBld, setRBld] = useState("");
  const [rNo, setRNo] = useState("");
  const [bdRoom, setBdRoom] = useState("");
  const [bdCode, setBdCode] = useState("");
  const [alBed, setAlBed] = useState("");
  const [alStu, setAlStu] = useState("");
  const [alFee, setAlFee] = useState("3000");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/hostel", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Hostel module is currently turned off or access denied.", "छात्रावास मॉड्यूल बंद है या पहुँच अस्वीकृत।"));
        return;
      }
      setBuildings(j.buildings ?? []);
      setRooms(j.rooms ?? []);
      setBeds(j.beds ?? []);
      setAllocations(j.allocations ?? []);
      setPasses(j.leavePasses ?? []);
      setStudents(j.students ?? []);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function post(payload: Record<string, unknown>, okMsg: string) {
    setError("");
    setSuccess("");
    const r = await fetch("/api/v1/staff/hostel", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Hostel action failed.", "छात्रावास कार्य विफल रहा।"));
      return false;
    }
    setSuccess(okMsg);
    await load();
    return true;
  }

  return (
    <DepartmentWorkspace
      titleEn="Hostel Management (Optional)"
      titleHi="छात्रावास प्रबंधन (वैकल्पिक)"
      subtitleEn="Stays strictly turned off unless confirmed for this school."
      subtitleHi="पुष्टि होने तक यह मॉड्यूल पूरी तरह बंद रहता है।"
      departmentEnabled={error ? false : true}
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      {!error && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_building", code: bCode, name: bName }, t("Building added.", "भवन जोड़ा गया।")).then((ok) => ok && setBName("")); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <h2 className="text-sm font-bold text-[#183451]">{t("Add building", "भवन जोड़ें")}</h2>
              <input required value={bCode} onChange={(e) => setBCode(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
              <input required value={bName} onChange={(e) => setBName(e.target.value)} placeholder={t("Building name", "भवन नाम")} className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
              <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-xs font-bold">{t("Save", "सहेजें")}</button>
            </form>
            <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_room", buildingId: rBld, roomNo: rNo }, t("Room added.", "कमरा जोड़ा गया।")).then((ok) => ok && setRNo("")); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <h2 className="text-sm font-bold text-[#183451]">{t("Add room", "कमरा जोड़ें")}</h2>
              <select required value={rBld} onChange={(e) => setRBld(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
                <option value="">{t("Building", "भवन")}</option>
                {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <input required value={rNo} onChange={(e) => setRNo(e.target.value)} placeholder="101" className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
              <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-xs font-bold">{t("Save", "सहेजें")}</button>
            </form>
            <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_bed", roomId: bdRoom, bedCode: bdCode }, t("Bed added.", "बिस्तर जोड़ा गया।")).then((ok) => ok && setBdCode("")); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <h2 className="text-sm font-bold text-[#183451]">{t("Add bed", "बिस्तर जोड़ें")}</h2>
              <select required value={bdRoom} onChange={(e) => setBdRoom(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
                <option value="">{t("Room", "कमरा")}</option>
                {rooms.map((r) => <option key={r.id} value={r.id}>{r.building_name} - {r.room_no}</option>)}
              </select>
              <input required value={bdCode} onChange={(e) => setBdCode(e.target.value)} placeholder="B1" className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
              <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-xs font-bold">{t("Save", "सहेजें")}</button>
            </form>
          </div>

          <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "allocate_bed", bedId: alBed, studentId: alStu, monthlyFeePaise: Math.round(Number(alFee) * 100) }, t("Bed allocated.", "बिस्तर आवंटित।")); }} className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <select required value={alBed} onChange={(e) => setAlBed(e.target.value)} className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
              <option value="">{t("Available bed", "खाली बिस्तर")}</option>
              {beds.filter((b) => b.status === "available").map((b) => <option key={b.id} value={b.id}>{b.room_no} / {b.bed_code}</option>)}
            </select>
            <select required value={alStu} onChange={(e) => setAlStu(e.target.value)} className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
              <option value="">{t("Student", "छात्र")}</option>
              {students.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
            </select>
            <input type="number" min={0} value={alFee} onChange={(e) => setAlFee(e.target.value)} aria-label={t("Monthly fee INR", "मासिक शुल्क ₹")} className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
            <button type="submit" className="min-h-[42px] rounded-xl bg-emerald-700 text-white text-xs font-bold">{t("Allocate bed", "आवंटित करें")}</button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <h2 className="text-sm font-bold text-[#183451]">{t("Active stays", "सक्रिय छात्र")} ({allocations.length})</h2>
            {allocations.map((a) => (
              <div key={a.id} className="border-t border-slate-100 pt-2 flex flex-wrap justify-between gap-2 text-sm">
                <span>{a.student_name} · {a.room_no}/{a.bed_code}</span>
                <div className="space-x-2">
                  <button type="button" onClick={() => void post({ action: "create_leave_pass", allocationId: a.id, guardianApproved: true, reason: "Weekend home visit" }, t("Leave pass requested.", "छुट्टी पास दर्ज।"))} className="min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs font-bold">{t("Leave pass", "छुट्टी पास")}</button>
                  <button type="button" onClick={() => void post({ action: "propose_hostel_charge", allocationId: a.id }, t("Hostel charge proposal sent to accounts.", "शुल्क प्रस्ताव भेजा गया।"))} className="min-h-[36px] px-3 rounded-lg bg-[#183451] text-white text-xs font-bold">{t("Propose fee", "शुल्क प्रस्ताव")}</button>
                </div>
              </div>
            ))}
          </div>

          {passes.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <h2 className="text-sm font-bold text-[#183451]">{t("Leave passes", "छुट्टी पास")}</h2>
              {passes.map((p) => (
                <div key={p.id} className="border-t border-slate-100 pt-2 flex flex-wrap justify-between gap-2 text-sm">
                  <span>{p.student_name} · {p.status}</span>
                  <div className="space-x-2">
                    {p.status === "requested" && <button type="button" onClick={() => void post({ action: "decide_leave_pass", passId: p.id, decision: "approved" }, t("Pass approved.", "स्वीकृत।"))} className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold">{t("Approve", "स्वीकृत")}</button>}
                    {p.status === "approved" && <button type="button" onClick={() => void post({ action: "leave_gate", passId: p.id, status: "out" }, t("Marked out.", "बाहर दर्ज।"))} className="min-h-[36px] px-3 rounded-lg bg-amber-700 text-white text-xs font-bold">{t("Gate out", "बाहर")}</button>}
                    {p.status === "out" && <button type="button" onClick={() => void post({ action: "leave_gate", passId: p.id, status: "returned" }, t("Marked returned.", "वापस दर्ज।"))} className="min-h-[36px] px-3 rounded-lg bg-[#183451] text-white text-xs font-bold">{t("Returned", "वापसी")}</button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </DepartmentWorkspace>
  );
}
