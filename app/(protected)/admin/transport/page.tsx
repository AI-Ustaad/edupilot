"use client";
import { useMemo, useState } from "react";
import { Loader2, Plus, Trash2, Bus, MapPin, User, ArrowUp, ArrowDown, Check, X, Minus } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import {
  useBuses,
  useTransportRoutes,
  useSaveTransportRoute,
  useDeleteTransportRoute,
  useTransportDrivers,
  useSaveTransportDriver,
  useDeleteTransportDriver,
  useTransportAssignedStudents,
  useAssignTransportStudent,
  useTransportBoarding,
  useMarkBoarding,
} from "@/hooks/useAdmin";
import { useStudents } from "@/hooks/useStudents";
import { TableSkeleton } from "@/components/Skeletons";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";

const inputCls = "border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500 outline-none w-full";
const today = () => new Date().toISOString().slice(0, 10);

type StopDraft = { id: string; name: string; pickupTime: string };

function newStopId() {
  return `stop_${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
}

const STATUS_LABEL: Record<string, string> = { boarded: "Boarded", alighted: "Alighted", absent: "Absent" };

export default function TransportPage() {
  const { data: routes = [], isLoading: routesLoading } = useTransportRoutes();
  const { data: drivers = [], isLoading: driversLoading } = useTransportDrivers();
  const { data: buses = [] } = useBuses();
  const { data: students = [] } = useStudents();
  const saveRoute = useSaveTransportRoute();
  const deleteRoute = useDeleteTransportRoute();
  const saveDriver = useSaveTransportDriver();
  const deleteDriver = useDeleteTransportDriver();
  const assignStudent = useAssignTransportStudent();
  const markBoarding = useMarkBoarding();

  // ── Route form ──
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [routeName, setRouteName] = useState("");
  const [routeBusId, setRouteBusId] = useState("");
  const [routeDriverId, setRouteDriverId] = useState("");
  const [stops, setStops] = useState<StopDraft[]>([{ id: newStopId(), name: "", pickupTime: "" }]);
  const [routeToDelete, setRouteToDelete] = useState<{ id: string; name: string } | null>(null);

  const resetRouteForm = () => {
    setEditingRouteId(null);
    setRouteName("");
    setRouteBusId("");
    setRouteDriverId("");
    setStops([{ id: newStopId(), name: "", pickupTime: "" }]);
  };

  const startEditRoute = (route: any) => {
    setEditingRouteId(route.id);
    setRouteName(route.name || "");
    setRouteBusId(route.busId || "");
    setRouteDriverId(route.driverId || "");
    setStops(
      (route.stops || []).map((s: any) => ({ id: s.id, name: s.name, pickupTime: s.pickupTime || "" }))
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const moveStop = (index: number, dir: -1 | 1) => {
    const next = [...stops];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setStops(next);
  };

  const handleSaveRoute = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanStops = stops
      .map((s, i) => ({ id: s.id, name: s.name.trim(), order: i + 1, pickupTime: s.pickupTime || undefined }))
      .filter((s) => s.name);
    if (cleanStops.length === 0) return;
    saveRoute.mutate(
      {
        ...(editingRouteId ? { id: editingRouteId } : {}),
        name: routeName.trim(),
        busId: routeBusId || null,
        driverId: routeDriverId || null,
        stops: cleanStops,
      },
      { onSuccess: resetRouteForm }
    );
  };

  // ── Driver form ──
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [driverLicense, setDriverLicense] = useState("");
  const [driverBusId, setDriverBusId] = useState("");
  const [driverRouteId, setDriverRouteId] = useState("");
  const [driverToDelete, setDriverToDelete] = useState<{ id: string; name: string } | null>(null);

  const handleSaveDriver = (e: React.FormEvent) => {
    e.preventDefault();
    saveDriver.mutate(
      { name: driverName.trim(), phone: driverPhone || undefined, licenseNumber: driverLicense || undefined, busId: driverBusId || null, routeId: driverRouteId || null },
      {
        onSuccess: () => {
          setDriverName(""); setDriverPhone(""); setDriverLicense(""); setDriverBusId(""); setDriverRouteId("");
        },
      }
    );
  };

  // ── Assignment + boarding ──
  const [boardRouteId, setBoardRouteId] = useState("");
  const [tripDate, setTripDate] = useState(today());
  const [direction, setDirection] = useState<"pickup" | "dropoff">("pickup");
  const [assignStudentId, setAssignStudentId] = useState("");
  const [assignStopId, setAssignStopId] = useState("");
  const { data: assigned = [] } = useTransportAssignedStudents(boardRouteId || undefined);
  const { data: boardingRows = [] } = useTransportBoarding(
    boardRouteId || undefined, tripDate, direction
  );
  const boardingByStudent = useMemo(() => {
    const map = new Map<string, any>();
    boardingRows.forEach((r: any) => map.set(r.studentId, r));
    return map;
  }, [boardingRows]);
  const boardRoute = routes.find((r: any) => r.id === boardRouteId);

  const handleAssign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignStudentId || !boardRouteId) return;
    assignStudent.mutate({ studentId: assignStudentId, routeId: boardRouteId, stopId: assignStopId || null });
  };

  const driverNameById = (id?: string | null) => drivers.find((d: any) => d.id === id)?.name || "—";
  const busNumberById = (id?: string | null) => buses.find((b: any) => b.id === id)?.busNumber || "—";

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-8">
      <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
        <Bus className="text-blue-600" /> Transport
      </h1>
      <p className="text-gray-500 -mt-4">Routes with ordered stops, drivers, student assignments and boarding attendance.</p>

      {/* ── Routes ── */}
      <section className="space-y-4">
        <h2 className="font-bold text-lg text-gray-800 flex items-center gap-2"><MapPin size={18} /> Routes</h2>
        <RequirePermission permissions={[PERMISSIONS.transport.create]}>
          <form onSubmit={handleSaveRoute} className="bg-white border rounded-2xl p-6 space-y-4 shadow-sm">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <input placeholder="Route name *" value={routeName} onChange={(e) => setRouteName(e.target.value)} className={inputCls} required />
              <select value={routeBusId} onChange={(e) => setRouteBusId(e.target.value)} className={inputCls}>
                <option value="">No bus assigned</option>
                {buses.map((b: any) => <option key={b.id} value={b.id}>{b.busNumber}</option>)}
              </select>
              <select value={routeDriverId} onChange={(e) => setRouteDriverId(e.target.value)} className={inputCls}>
                <option value="">No driver assigned</option>
                {drivers.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-bold text-gray-700">Stops in travel order *</p>
              {stops.map((stop, i) => (
                <div key={stop.id} className="flex gap-2 items-center">
                  <span className="w-6 text-center font-black text-gray-400">{i + 1}</span>
                  <input placeholder={`Stop ${i + 1} name`} value={stop.name} onChange={(e) => setStops(stops.map((s) => s.id === stop.id ? { ...s, name: e.target.value } : s))} className={inputCls} />
                  <input type="time" value={stop.pickupTime} onChange={(e) => setStops(stops.map((s) => s.id === stop.id ? { ...s, pickupTime: e.target.value } : s))} className={`${inputCls} max-w-[140px]`} title="Pickup time" />
                  <button type="button" onClick={() => moveStop(i, -1)} disabled={i === 0} className="p-2 rounded-lg hover:bg-slate-100 disabled:opacity-30" title="Move up"><ArrowUp size={16} /></button>
                  <button type="button" onClick={() => moveStop(i, 1)} disabled={i === stops.length - 1} className="p-2 rounded-lg hover:bg-slate-100 disabled:opacity-30" title="Move down"><ArrowDown size={16} /></button>
                  <button type="button" onClick={() => setStops(stops.filter((s) => s.id !== stop.id))} disabled={stops.length === 1} className="p-2 rounded-lg hover:bg-red-50 text-red-500 disabled:opacity-30" title="Remove stop"><X size={16} /></button>
                </div>
              ))}
              <button type="button" onClick={() => setStops([...stops, { id: newStopId(), name: "", pickupTime: "" }])} className="text-sm font-bold text-blue-600 hover:underline flex items-center gap-1"><Plus size={14} /> Add stop</button>
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={saveRoute.isPending} className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl font-bold flex items-center gap-2 disabled:opacity-50">
                {saveRoute.isPending ? <Loader2 className="animate-spin" size={18} /> : <><Plus size={18} /> {editingRouteId ? "Update Route" : "Add Route"}</>}
              </button>
              {editingRouteId && <button type="button" onClick={resetRouteForm} className="px-6 py-3 rounded-xl font-bold border">Cancel edit</button>}
            </div>
          </form>
        </RequirePermission>

        {routesLoading ? <TableSkeleton rows={3} cols={2} /> : (
          <div className="bg-white border rounded-2xl p-6 shadow-sm space-y-3">
            {routes.length === 0 ? <p className="text-gray-400 text-center py-6">No routes yet.</p> : routes.map((route: any) => (
              <div key={route.id} className="border-b pb-3 last:border-0">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-bold text-gray-900">{route.name}</p>
                    <p className="text-sm text-gray-500">Bus: {busNumberById(route.busId)} | Driver: {driverNameById(route.driverId)}</p>
                  </div>
                  <div className="flex gap-1">
                    <button onClick={() => startEditRoute(route)} className="text-blue-600 hover:bg-blue-50 px-3 py-2 rounded-lg text-sm font-bold">Edit</button>
                    <button onClick={() => setRouteToDelete({ id: route.id, name: route.name })} className="text-red-500 hover:bg-red-50 p-2 rounded-lg" title="Delete route"><Trash2 size={16} /></button>
                  </div>
                </div>
                <ol className="mt-2 flex flex-wrap gap-1">
                  {(route.stops || []).map((s: any) => (
                    <li key={s.id} className="text-xs font-bold bg-slate-100 rounded-full px-2 py-1">{s.order}. {s.name}{s.pickupTime ? ` (${s.pickupTime})` : ""}</li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── Drivers ── */}
      <section className="space-y-4">
        <h2 className="font-bold text-lg text-gray-800 flex items-center gap-2"><User size={18} /> Drivers</h2>
        <RequirePermission permissions={[PERMISSIONS.transport.create]}>
          <form onSubmit={handleSaveDriver} className="bg-white border rounded-2xl p-6 space-y-4 shadow-sm">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <input placeholder="Driver name *" value={driverName} onChange={(e) => setDriverName(e.target.value)} className={inputCls} required />
              <input placeholder="Phone" value={driverPhone} onChange={(e) => setDriverPhone(e.target.value)} className={inputCls} />
              <input placeholder="Licence number" value={driverLicense} onChange={(e) => setDriverLicense(e.target.value)} className={inputCls} />
              <select value={driverBusId} onChange={(e) => setDriverBusId(e.target.value)} className={inputCls}>
                <option value="">No bus assigned</option>
                {buses.map((b: any) => <option key={b.id} value={b.id}>{b.busNumber}</option>)}
              </select>
              <select value={driverRouteId} onChange={(e) => setDriverRouteId(e.target.value)} className={inputCls}>
                <option value="">No route assigned</option>
                {routes.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <button type="submit" disabled={saveDriver.isPending} className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl font-bold flex items-center gap-2 disabled:opacity-50">
              {saveDriver.isPending ? <Loader2 className="animate-spin" size={18} /> : <><Plus size={18} /> Add Driver</>}
            </button>
          </form>
        </RequirePermission>
        {driversLoading ? <TableSkeleton rows={3} cols={2} /> : (
          <div className="bg-white border rounded-2xl p-6 shadow-sm space-y-3">
            {drivers.length === 0 ? <p className="text-gray-400 text-center py-6">No drivers yet.</p> : drivers.map((d: any) => (
              <div key={d.id} className="flex items-center justify-between border-b pb-3 last:border-0">
                <div>
                  <p className="font-bold text-gray-900">{d.name}</p>
                  <p className="text-sm text-gray-500">{d.phone || "No phone"}{d.licenseNumber ? ` | Licence: ${d.licenseNumber}` : ""}</p>
                  <p className="text-sm text-gray-500">Bus: {busNumberById(d.busId)} | Route: {routes.find((r: any) => r.id === d.routeId)?.name || "—"}</p>
                </div>
                <button onClick={() => setDriverToDelete({ id: d.id, name: d.name })} className="text-red-500 hover:bg-red-50 p-2 rounded-lg" title="Delete driver"><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── Assignments + boarding ── */}
      <section className="space-y-4">
        <h2 className="font-bold text-lg text-gray-800 flex items-center gap-2"><Check size={18} /> Assignments &amp; Boarding Attendance</h2>
        <div className="bg-white border rounded-2xl p-6 shadow-sm space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <select value={boardRouteId} onChange={(e) => { setBoardRouteId(e.target.value); setAssignStopId(""); }} className={inputCls}>
              <option value="">Select a route</option>
              {routes.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <input type="date" value={tripDate} onChange={(e) => setTripDate(e.target.value)} className={inputCls} />
            <select value={direction} onChange={(e) => setDirection(e.target.value as "pickup" | "dropoff")} className={inputCls}>
              <option value="pickup">Pickup trip</option>
              <option value="dropoff">Drop-off trip</option>
            </select>
          </div>

          {boardRouteId && (
            <>
              <form onSubmit={handleAssign} className="flex flex-wrap gap-2">
                <select value={assignStudentId} onChange={(e) => setAssignStudentId(e.target.value)} className={`${inputCls} flex-1 min-w-[200px]`}>
                  <option value="">Assign a student…</option>
                  {students.map((s: any) => <option key={s.id} value={s.id}>{s.fullName} — {s.classGrade || ""} {s.section || ""}</option>)}
                </select>
                <select value={assignStopId} onChange={(e) => setAssignStopId(e.target.value)} className={`${inputCls} flex-1 min-w-[160px]`}>
                  <option value="">No stop</option>
                  {(boardRoute?.stops || []).map((s: any) => <option key={s.id} value={s.id}>{s.order}. {s.name}</option>)}
                </select>
                <button type="submit" disabled={!assignStudentId || assignStudent.isPending} className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-3 rounded-xl font-bold disabled:opacity-50">Assign</button>
              </form>

              {assigned.length === 0 ? (
                <p className="text-gray-400 text-center py-4">No students assigned to this route yet.</p>
              ) : (
                <div className="space-y-2">
                  {assigned.map((s: any) => {
                    const row = boardingByStudent.get(s.id);
                    const stopName = (boardRoute?.stops || []).find((st: any) => st.id === s.transportStopId)?.name;
                    return (
                      <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 border rounded-xl px-3 py-2">
                        <div>
                          <p className="font-bold text-gray-900">{s.fullName}</p>
                          <p className="text-xs text-gray-500">{s.classGrade || ""} {s.section || ""}{stopName ? ` | Stop: ${stopName}` : ""}</p>
                        </div>
                        <div className="flex items-center gap-1">
                          {(["boarded", "alighted", "absent"] as const).map((status) => (
                            <button
                              key={status}
                              onClick={() => markBoarding.mutate({ routeId: boardRouteId, tripDate, direction, studentId: s.id, stopId: s.transportStopId ?? null, status })}
                              disabled={markBoarding.isPending}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${row?.status === status ? "bg-blue-600 text-white" : "bg-slate-100 text-gray-700 hover:bg-slate-200"}`}
                            >
                              {STATUS_LABEL[status]}
                            </button>
                          ))}
                          <button
                            onClick={() => assignStudent.mutate({ studentId: s.id, routeId: null, stopId: null })}
                            className="p-1.5 rounded-lg text-red-500 hover:bg-red-50" title="Remove from route"
                          ><Minus size={16} /></button>
                        </div>
                      </div>
                    );
                  })}
                  <p className="text-xs text-gray-400">Marking the same student twice for this trip updates the row — a child can never be counted boarded twice for one trip.</p>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <ConfirmDeleteModal
        isOpen={!!routeToDelete}
        title="Delete Route"
        description="Are you sure you want to delete this route? Assigned students will be unassigned; past boarding records are kept."
        itemName={routeToDelete ? `Route: ${routeToDelete.name}` : undefined}
        isDeleting={deleteRoute.isPending}
        onConfirm={() => routeToDelete && deleteRoute.mutate(routeToDelete.id, { onSettled: () => setRouteToDelete(null) })}
        onCancel={() => setRouteToDelete(null)}
      />
      <ConfirmDeleteModal
        isOpen={!!driverToDelete}
        title="Delete Driver"
        description="Are you sure you want to remove this driver? Any route they drove will be left without a driver."
        itemName={driverToDelete ? `Driver: ${driverToDelete.name}` : undefined}
        isDeleting={deleteDriver.isPending}
        onConfirm={() => driverToDelete && deleteDriver.mutate(driverToDelete.id, { onSettled: () => setDriverToDelete(null) })}
        onCancel={() => setDriverToDelete(null)}
      />
    </div>
  );
}
