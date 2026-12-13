"use client";
import { useState, useEffect } from "react";
import { CreditCard, CheckCircle2, Loader2 } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import apiClient from "@/lib/api/client";
import { safeObject } from "@/lib/api/safeResponse";
import { useToast } from "@/components/ToastProvider";

export default function AddonsPage() {
  // WhatsApp addon REMOVED (F6 residual): there is no WhatsApp sender and
  // nothing in the codebase ever read `addons.whatsapp` — the toggle wrote
  // to an endpoint that ignored it, so it only promised a feature that
  // does not exist. WhatsApp/SMS stay disabled per owner decision; a real
  // WhatsApp integration is phase 2 scope, not a toggle.
  // `sendgrid` was likewise dead state with no card; only `stripe` remains.
  const [addons, setAddons] = useState({ stripe: true });
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState<string | null>(null);
  const { showToast } = useToast();

  useEffect(() => {
    const fetchAddons = async () => {
      try {
        // Real addons store: GET /api/v1/addons returns the stored addons
        // doc ({ success, data }). The old GET /settings returned only
        // school configuration (no `addons` field), so the toggles could
        // never load a saved value.
        const res = await apiClient.get("/addons");
        const data = safeObject(res);
        setAddons({ stripe: typeof data.stripe === "boolean" ? data.stripe : true });
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchAddons();
  }, []);

  const toggle = async (key: keyof typeof addons) => {
    setUpdating(key);
    const newAddons = { ...addons, [key]: !addons[key] };
    try {
      // Real addons store: POST /api/v1/addons saves the bare addons object.
      // The old PUT /settings ignored `addons` in the body entirely (it
      // saves school configuration), so toggling showed a success toast
      // while persisting nothing.
      await apiClient.post("/addons", newAddons);
      setAddons(newAddons);
      showToast("Add-on updated successfully!", "success");
    } catch (err) {
      showToast("Failed to update add-on.", "error");
    } finally {
      setUpdating(null);
    }
  };

  if (loading) return <div className="flex h-96 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>;

  return (
    <RequirePermission permissions={[PERMISSIONS.settings.manage]}>
      <div className="p-6 max-w-4xl mx-auto space-y-6">
        <h1 className="text-2xl font-black text-gray-900">Add-ons & Integrations</h1>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white border rounded-2xl p-6 flex justify-between items-center shadow-sm">
            <div className="flex gap-4 items-center">
              <div className="bg-purple-100 text-purple-600 p-3 rounded-xl"><CreditCard size={24} /></div>
              <div>
                <h3 className="font-bold text-gray-900">Stripe Payments</h3>
                <p className="text-xs text-gray-500">Accept fee payments online. {addons.stripe ? "Preference on — payments stay off until Stripe keys are configured by the owner (see Online Payments)." : "Off."}</p>
              </div>
            </div>
            <button onClick={() => toggle("stripe")} disabled={updating === "stripe"} className={`px-4 py-2 rounded-lg font-bold text-sm ${addons.stripe ? "bg-purple-600 text-white" : "bg-gray-100 text-gray-600"}`}>
              {updating === "stripe" ? <Loader2 size={16} className="animate-spin" /> : addons.stripe ? "Preference On" : "Enable"}
            </button>
          </div>
        </div>
      </div>
    </RequirePermission>
  );
}
