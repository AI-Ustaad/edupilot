"use client";
import { Loader2, AlertCircle, Bus, MapPin, User } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useParentTransport } from "@/hooks/useParents";

export default function ParentTransportPage() {
  const { data: children = [], isLoading, error } = useParentTransport();

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="animate-spin text-blue-600" size={32} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 text-center text-red-500 flex flex-col items-center gap-2">
        <AlertCircle size={32} />
        <p>Failed to load transport details.</p>
      </div>
    );
  }

  return (
    <RequirePermission permissions={[PERMISSIONS.parents.view]}>
      <div className="p-6 max-w-4xl mx-auto space-y-6">
        <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
          <Bus className="text-blue-600" /> Transport
        </h1>
        <p className="text-gray-500">Your children&apos;s school transport — route, stop and driver.</p>

        {children.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm">
            <p className="font-medium">No children linked to your account yet. Please contact school administration.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {children.map((child: any) => (
              <div key={child.studentId} className="bg-white p-6 rounded-2xl border shadow-sm space-y-3">
                <h2 className="text-lg font-black text-gray-900">{child.studentName}</h2>
                {!child.route ? (
                  <p className="text-gray-400">No transport assigned for this child.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                    <div className="flex items-start gap-2">
                      <MapPin className="text-blue-600 shrink-0 mt-0.5" size={16} />
                      <div>
                        <p className="text-gray-500 font-bold text-[10px] uppercase">Route</p>
                        <p className="font-bold text-gray-900">{child.route.name}</p>
                        <p className="text-gray-500">{child.busNumber ? `Bus ${child.busNumber}` : "No bus linked"}</p>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <MapPin className="text-green-600 shrink-0 mt-0.5" size={16} />
                      <div>
                        <p className="text-gray-500 font-bold text-[10px] uppercase">Stop</p>
                        <p className="font-bold text-gray-900">
                          {child.stop ? `${child.stop.order}. ${child.stop.name}` : "No stop assigned"}
                        </p>
                        {child.stop?.pickupTime && <p className="text-gray-500">Pickup {child.stop.pickupTime}</p>}
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <User className="text-purple-600 shrink-0 mt-0.5" size={16} />
                      <div>
                        <p className="text-gray-500 font-bold text-[10px] uppercase">Driver</p>
                        <p className="font-bold text-gray-900">{child.driver?.name || "Not assigned"}</p>
                        {child.driver?.phone && <p className="text-gray-500">{child.driver.phone}</p>}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </RequirePermission>
  );
}
