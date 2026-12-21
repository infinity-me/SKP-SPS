"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Printer } from "lucide-react";

interface CalendarItem {
  id: string;
  title: string;
  description: string | null;
  type: string;
  startsOn: string;
  endsOn: string;
  isSchoolClosed: boolean;
}

export default function CalendarPage() {
  const [items, setItems] = useState<CalendarItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [type, setType] = useState("");

  const load = async (evType: string) => {
    setLoading(true);
    setError(false);
    try {
      const p = new URLSearchParams({ limit: "100" });
      if (evType) p.set("type", evType);
      const res = await fetch(`/api/v1/public/calendar?${p.toString()}`);
      if (!res.ok) throw new Error("failed");
      const json = await (res.json() as Promise<any>);
      setItems(json.items ?? []);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load("");
  }, []);

  return (
    <div className="bg-[#f3f6fa] px-6 py-12 text-[#172b40]">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-3xl font-bold text-[#183451]">School Calendar</h1>
            <p className="mt-2 text-slate-600">Published holidays, exams, meetings, and school events.</p>
          </div>
          <div className="print:hidden flex gap-2">
            <select
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                load(e.target.value);
              }}
              aria-label="Filter event type"
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="">All events</option>
              <option value="holiday">Holidays</option>
              <option value="exam">Exams</option>
              <option value="event">Events</option>
              <option value="meeting">Meetings</option>
              <option value="vacation">Vacations</option>
            </select>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-[#183451]"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print
            </button>
          </div>
        </div>

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Loading calendar...</div>
        ) : error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
            Could not load calendar right now.
            <button type="button" onClick={() => load(type)} className="ml-3 underline font-semibold">Retry</button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            No published calendar events yet. Confirm holiday dates directly with the school office.
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f3f6fa] text-[#183451]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Event</th>
                  <th className="px-4 py-3 font-semibold">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((ev) => (
                  <tr key={ev.id}>
                    <td className="whitespace-nowrap px-4 py-3 font-medium">
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarDays className="h-4 w-4 text-[#c59b27]" aria-hidden="true" />
                        {ev.startsOn}{ev.endsOn && ev.endsOn !== ev.startsOn ? ` – ${ev.endsOn}` : ""}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#172b40]">{ev.title}</p>
                      {ev.description && <p className="text-xs text-slate-600">{ev.description}</p>}
                    </td>
                    <td className="px-4 py-3 capitalize">
                      {ev.type}
                      {ev.isSchoolClosed && (
                        <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Closed</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
