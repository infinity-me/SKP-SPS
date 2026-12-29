"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import DepartmentWorkspace from "@/components/office/DepartmentWorkspace";
import { useOfficeLocale } from "@/components/office/LocaleContext";

interface Veh { id: string; vehicle_no: string; label: string; capacity: number; status: string }
interface Stop { id: string; code: string; name: string }
interface RouteRow { id: string; route_code: string; name: string; direction: string; effective_capacity: number; vehicle_no?: string }
interface Assign { id: string; student_name?: string; route_name?: string; stop_name?: string; direction: string }
interface Trip { id: string; route_name?: string; vehicle_no?: string; trip_date: string; direction: string; status: string; roster_snapshot?: Array<{ studentId: string; name?: string; stop?: string }> }
interface StudentRef { id: string; full_name: string; admission_no: string }
interface StaffRef { id: string; display_name: string }

export default function TransportPage() {
  const { t } = useOfficeLocale();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [locationEnabled, setLocationEnabled] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [vehicles, setVehicles] = useState<Veh[]>([]);
  const [stops, setStops] = useState<Stop[]>([]);
  const [routes, setRoutes] = useState<RouteRow[]>([]);
  const [assignments, setAssignments] = useState<Assign[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [students, setStudents] = useState<StudentRef[]>([]);
  const [drivers, setDrivers] = useState<StaffRef[]>([]);

  const [vNo, setVNo] = useState("");
  const [vLabel, setVLabel] = useState("");
  const [vCap, setVCap] = useState(30);
  const [sCode, setSCode] = useState("");
  const [sName, setSName] = useState("");
  const [rCode, setRCode] = useState("");
  const [rName, setRName] = useState("");
  const [rVeh, setRVeh] = useState("");
  const [rDriver, setRDriver] = useState("");
  const [aStu, setAStu] = useState("");
  const [aRoute, setARoute] = useState("");
  const [aStop, setAStop] = useState("");
  const [tRoute, setTRoute] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/v1/staff/transport", { credentials: "same-origin", cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Record<string, any> | null;
      if (!r.ok || !j?.success) {
        setError(j?.message || t("Transport access denied.", "परिवहन पहुँच अस्वीकृत।"));
        return;
      }
      setEnabled(Boolean(j.departmentEnabled));
      setLocationEnabled(Boolean(j.locationEnabled));
      setVehicles(j.vehicles ?? []);
      setStops(j.stops ?? []);
      setRoutes(j.routes ?? []);
      setAssignments(j.assignments ?? []);
      setTrips(j.trips ?? []);
      setStudents(j.students ?? []);
      setDrivers(j.drivers ?? []);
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
    const r = await fetch("/api/v1/staff/transport", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await r.json().catch(() => null)) as Record<string, any> | null;
    if (!r.ok || !j?.success) {
      setError(j?.message || t("Transport action failed.", "परिवहन कार्य विफल रहा।"));
      return false;
    }
    setSuccess(okMsg);
    await load();
    return true;
  }

  return (
    <DepartmentWorkspace
      titleEn="Transport & Trips"
      titleHi="परिवहन और यात्राएँ"
      subtitleEn={locationEnabled ? "Live location enabled for active trips only." : "Manual boarding verification active (location tracking turned off)."}
      subtitleHi={locationEnabled ? "सक्रिय यात्राओं के लिए वाहन लोकेशन चालू है।" : "केवल मैनुअल बोर्डिंग सत्यापन सक्रिय (लोकेशन ट्रैकिंग बंद)।"}
      departmentEnabled={enabled}
      loading={loading}
      error={error}
      success={success}
      onRetry={() => void load()}
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_vehicle", vehicleNo: vNo, label: vLabel, capacity: vCap }, t("Vehicle added.", "वाहन जोड़ा गया।")).then((ok) => { if (ok) { setVNo(""); setVLabel(""); } }); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-[#183451]">{t("Add vehicle", "वाहन जोड़ें")}</h2>
          <input required value={vNo} onChange={(e) => setVNo(e.target.value)} placeholder="UP52-XX-1234" className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <input required value={vLabel} onChange={(e) => setVLabel(e.target.value)} placeholder={t("Label (e.g. Bus 1)", "नाम")} className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <input type="number" min={1} max={100} value={vCap} onChange={(e) => setVCap(Number(e.target.value))} aria-label={t("Capacity", "क्षमता")} className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Save vehicle", "वाहन सहेजें")}</button>
        </form>

        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_stop", code: sCode, name: sName }, t("Stop added.", "स्टॉप जोड़ा गया।")).then((ok) => { if (ok) { setSCode(""); setSName(""); } }); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-[#183451]">{t("Add stop", "स्टॉप जोड़ें")}</h2>
          <input required value={sCode} onChange={(e) => setSCode(e.target.value)} placeholder="STP-1" className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <input required value={sName} onChange={(e) => setSName(e.target.value)} placeholder={t("Stop name", "स्टॉप का नाम")} className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Save stop", "स्टॉप सहेजें")}</button>
        </form>

        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "create_route", routeCode: rCode, name: rName, vehicleId: rVeh || undefined, driverProfileId: rDriver || undefined, effectiveCapacity: vCap }, t("Route added.", "रूट जोड़ा गया।")).then((ok) => { if (ok) { setRCode(""); setRName(""); } }); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-[#183451]">{t("Add route", "रूट जोड़ें")}</h2>
          <input required value={rCode} onChange={(e) => setRCode(e.target.value)} placeholder="RT-1" className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <input required value={rName} onChange={(e) => setRName(e.target.value)} placeholder={t("Route name", "रूट का नाम")} className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-sm" />
          <select value={rVeh} onChange={(e) => setRVeh(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-xs">
            <option value="">{t("Vehicle", "वाहन चुनें")}</option>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.vehicle_no} ({v.capacity})</option>)}
          </select>
          <select value={rDriver} onChange={(e) => setRDriver(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-xs">
            <option value="">{t("Driver", "चालक चुनें")}</option>
            {drivers.map((d) => <option key={d.id} value={d.id}>{d.display_name}</option>)}
          </select>
          <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Save route", "रूट सहेजें")}</button>
        </form>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void post({ action: "assign_seat", studentId: aStu, routeId: aRoute, stopId: aStop }, t("Rider seat assigned.", "छात्र सीट आवंटित।")); }} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-[#183451]">{t("Assign student seat", "छात्र सीट आवंटित करें")} ({assignments.length})</h2>
          <select required value={aStu} onChange={(e) => setAStu(e.target.value)} className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
            <option value="">{t("Choose student", "छात्र चुनें")}</option>
            {students.map((s) => <option key={s.id} value={s.id}>{s.full_name} ({s.admission_no})</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <select required value={aRoute} onChange={(e) => setARoute(e.target.value)} className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
              <option value="">{t("Route", "रूट")}</option>
              {routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <select required value={aStop} onChange={(e) => setAStop(e.target.value)} className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
              <option value="">{t("Stop", "स्टॉप")}</option>
              {stops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-emerald-700 text-white text-sm font-bold">{t("Assign seat", "सीट दें")}</button>
        </form>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-[#183451]">{t("Start trip", "यात्रा शुरू करें")}</h2>
          <div className="flex gap-2">
            <select value={tRoute} onChange={(e) => setTRoute(e.target.value)} className="flex-1 min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-sm">
              <option value="">{t("Choose route", "रूट चुनें")}</option>
              {routes.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.direction})</option>)}
            </select>
            <button type="button" onClick={() => tRoute && void post({ action: "create_trip", routeId: tRoute }, t("Trip started.", "यात्रा शुरू।"))} className="min-h-[42px] px-4 rounded-xl bg-[#183451] text-white text-sm font-bold">{t("Start trip", "शुरू")}</button>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {trips.map((tr) => (
          <div key={tr.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <p className="text-sm font-bold text-[#183451]">{tr.route_name} · {tr.trip_date} · {tr.status}</p>
              <div className="space-x-2">
                {tr.status !== "closed" && (
                  <>
                    <button type="button" onClick={() => void post({ action: "trip_event", tripId: tr.id, eventType: "breakdown", note: "Road delay" }, t("Breakdown logged.", "खराबी दर्ज।"))} className="min-h-[36px] px-3 rounded-lg border border-amber-400 text-amber-900 text-xs font-bold">{t("Breakdown", "खराबी")}</button>
                    <button type="button" onClick={() => void post({ action: "close_trip", tripId: tr.id }, t("Trip closed.", "यात्रा समाप्त।"))} className="min-h-[36px] px-3 rounded-lg bg-[#183451] text-white text-xs font-bold">{t("Close trip", "यात्रा बंद")}</button>
                  </>
                )}
              </div>
            </div>
            {(tr.roster_snapshot ?? []).map((rd) => (
              <div key={rd.studentId} className="flex flex-wrap justify-between items-center gap-2 border-t border-slate-100 pt-2 text-xs">
                <span>{rd.name || "Rider"} · {rd.stop || "Stop"}</span>
                {tr.status !== "closed" && (
                  <div className="space-x-1.5">
                    <button type="button" onClick={() => void post({ action: "trip_event", tripId: tr.id, studentId: rd.studentId, eventType: "boarded" }, t("Boarded.", "चढ़ा।"))} className="min-h-[34px] px-2.5 rounded-lg bg-emerald-700 text-white font-bold">{t("Board", "चढ़ा")}</button>
                    <button type="button" onClick={() => void post({ action: "trip_event", tripId: tr.id, studentId: rd.studentId, eventType: "dropped" }, t("Dropped.", "उतरा।"))} className="min-h-[34px] px-2.5 rounded-lg border border-slate-300 font-bold">{t("Drop", "उतरा")}</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </DepartmentWorkspace>
  );
}
