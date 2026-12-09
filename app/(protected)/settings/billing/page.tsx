"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard, Zap, Check, Loader2, FileText, Download, TrendingUp, AlertCircle, AlertTriangle } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useToast } from "@/components/ToastProvider";
import apiClient from "@/lib/api/client";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import { safeObject } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";
import { useDashboardMetrics } from "@/hooks/useDashboard";

/** Loose shapes of the subscription + dashboard payloads (T12: replaces explicit-any casts). */
interface SubscriptionStatusData {
  planId?: string;
  status?: string;
  cancelAtPeriodEnd?: boolean;
  aiUsageCount?: number;
  usage?: { students?: number; staff?: number; aiCalls?: number };
  limits?: { maxAiQuota?: number; aiMonthlyQuota?: number };
}
interface DashboardMetricsData {
  students?: number;
  totalStudents?: number;
  staff?: number;
  totalStaff?: number;
  aiUsageCount?: number;
}

const BILLING_PLANS = [
  { 
    id: "free", 
    name: "Free", 
    price: 0, 
    limits: { students: 50, staff: 10, aiQuota: 50 },
    features: ["Core Student Management", "Basic Attendance", "Manual Grading", "50 AI Calls / month", "Email Notices"]
  },
  { 
    id: "starter", 
    name: "Starter", 
    price: 2000, 
    limits: { students: 200, staff: 50, aiQuota: 500 },
    features: ["Up to 200 Students", "50 Staff Accounts", "Full Exam Center", "Fee Invoicing & Receipts", "500 AI Calls / month", "Standard Support"]
  },
  { 
    id: "professional", 
    name: "Professional", 
    price: 3000, 
    limits: { students: 1000, staff: 200, aiQuota: 2500 },
    features: ["Up to 1,000 Students", "200 Staff Accounts", "AI Exam & Timetable Copilot", "2,500 AI Calls / month", "White Label Portal", "Priority Support"]
  },
  { 
    id: "enterprise", 
    name: "Enterprise", 
    price: 5000, 
    limits: { students: 999999, staff: 999999, aiQuota: 10000 },
    features: ["Unlimited Students", "Unlimited Staff", "Custom Multi-Campus", "10,000+ AI Calls / month", "Full AI Suite Access", "Dedicated Account Manager"]
  },
];

export default function EnterpriseBillingPage() {
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  // 1. Fetch Real Dashboard Usage Metrics
  const { data: dashboardData, isLoading: isDashboardLoading } = useDashboardMetrics();

  // 2. Fetch Real Subscription Status
  const { data: subData, isLoading: isSubLoading } = useQuery({
    queryKey: ["subscription", tenantId],
    queryFn: async () => {
      const res = await apiClient.get("/subscriptions");
      return safeObject(res);
    },
    enabled: !!tenantId && tenantId !== "unknown",
  });

  // Typed views of the untyped payloads (both come back as `any` via safeObject).
  const sub = subData as SubscriptionStatusData | undefined;
  const dash = dashboardData as DashboardMetricsData | undefined;

  const currentPlanId = sub?.planId || "free";
  const currentPlan = BILLING_PLANS.find(p => p.id === currentPlanId) || BILLING_PLANS[0];

  const studentsUsed = Number(
    sub?.usage?.students ??
    dash?.students ??
    dash?.totalStudents ??
    0
  );
  const staffUsed = Number(
    sub?.usage?.staff ??
    dash?.staff ??
    dash?.totalStaff ??
    0
  );
  const aiUsed = Number(
    sub?.usage?.aiCalls ??
    sub?.aiUsageCount ??
    dash?.aiUsageCount ??
    0
  );

  const studentUsagePercent = currentPlan.limits.students >= 999999 
    ? 1 
    : Math.min((studentsUsed / currentPlan.limits.students) * 100, 100);

  const staffUsagePercent = currentPlan.limits.staff >= 999999 
    ? 1 
    : Math.min((staffUsed / currentPlan.limits.staff) * 100, 100);

  // T6: the AI limit comes strictly from the subscription limits returned
  // by /api/v1/subscriptions (plan limit or an explicit custom limit).
  // There is no demo-tenant bypass: no tenantId/email string match may
  // raise any tenant's quota.
  const aiLimit = Number(
    sub?.limits?.maxAiQuota ||
    sub?.limits?.aiMonthlyQuota ||
    currentPlan.limits.aiQuota ||
    500
  );
  const aiUsagePercent = Math.min((aiUsed / aiLimit) * 100, 100);

  const isPastDue = sub?.status === "past_due";
  const isCancelAtPeriodEnd = !!sub?.cancelAtPeriodEnd;
  const isStudentOverLimit = currentPlan.limits.students < 999999 && studentsUsed > currentPlan.limits.students;
  const isStaffOverLimit = currentPlan.limits.staff < 999999 && staffUsed > currentPlan.limits.staff;
  const isAiOverLimit = aiUsed >= aiLimit;
  const isQuotaExceeded = isStudentOverLimit || isStaffOverLimit || isAiOverLimit;
  const isAtStudentLimit = currentPlan.limits.students < 999999 && studentsUsed === currentPlan.limits.students;
  const isAtStaffLimit = currentPlan.limits.staff < 999999 && staffUsed === currentPlan.limits.staff;
  const isAtPlanLimit = isAtStudentLimit || isAtStaffLimit;

  // 3. Real Stripe Checkout & Subscription Activation Handler (DEF-006)
  const handleUpgrade = async (planId: string) => {
    setLoadingPlan(planId);
    try {
      if (planId === "free") {
        await apiClient.post("/subscriptions", { planId });
        showToast("Subscription updated to Free plan.", "success");
        queryClient.invalidateQueries({ queryKey: ["subscription", tenantId] });
      } else {
        const response: any = await apiClient.post("/stripe/create-checkout", { planId });
        const redirectUrl = response?.data?.url || response?.url;
        
        if (redirectUrl) {
          showToast("Redirecting to secure Stripe checkout...", "info");
          window.location.href = redirectUrl;
        } else {
          showToast("Checkout session created, redirecting...", "info");
          window.location.href = "/settings/billing?success=true";
        }
      }
    } catch (err: any) {
      // B12 follow-up: route through extractErrorMessage() so a platform
      // error object can never reach the toast and crash the app.
      const errorMsg = extractErrorMessage(err, "Failed to initiate Stripe checkout. Please ensure payment credentials are configured.");
      showToast(errorMsg, "error");
    } finally {
      setLoadingPlan(null);
    }
  };

  return (
    <RequirePermission permissions={[PERMISSIONS.settings.manage]}>
      <div className="p-6 max-w-7xl mx-auto space-y-8">
        <div>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
            <CreditCard className="text-blue-600" /> Subscription & Billing
          </h1>
          <p className="text-sm text-gray-500 mt-1">Manage your active plan, view real-time quota usage, and upgrade via Stripe.</p>
        </div>

        {/* Status & Guardrail Banners */}
        {isPastDue && (
          <div className="bg-red-50 border-2 border-red-300 rounded-2xl p-5 flex items-start gap-4 shadow-sm">
            <div className="p-2 bg-red-100 rounded-xl text-red-600 shrink-0">
              <AlertCircle size={24} />
            </div>
            <div className="flex-1">
              <h3 className="font-bold text-red-900 text-base">Payment Past Due</h3>
              <p className="text-sm text-red-700 mt-1">
                Your latest subscription renewal payment could not be processed. Please update your payment method or re-subscribe immediately to prevent service interruption.
              </p>
              <div className="mt-3 flex gap-3">
                <button
                  onClick={() => handleUpgrade(currentPlanId === "free" ? "starter" : currentPlanId)}
                  className="bg-red-600 hover:bg-red-700 text-white text-xs font-bold px-4 py-2 rounded-xl transition shadow-sm"
                >
                  Update Payment Method
                </button>
              </div>
            </div>
          </div>
        )}

        {isCancelAtPeriodEnd && (
          <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-5 flex items-start gap-4 shadow-sm">
            <div className="p-2 bg-amber-100 rounded-xl text-amber-600 shrink-0">
              <AlertTriangle size={24} />
            </div>
            <div className="flex-1">
              <h3 className="font-bold text-amber-900 text-base">Subscription Scheduled for Cancellation</h3>
              <p className="text-sm text-amber-700 mt-1">
                Your subscription is active but scheduled to cancel at the end of the current billing cycle. When canceled, your account will gracefully revert to the Free tier (50 students / 10 staff limit). All existing records will remain safe and accessible.
              </p>
            </div>
          </div>
        )}

        {isQuotaExceeded && (
          <div className="bg-orange-50 border-2 border-orange-300 rounded-2xl p-5 flex items-start gap-4 shadow-sm">
            <div className="p-2 bg-orange-100 rounded-xl text-orange-600 shrink-0">
              <AlertCircle size={24} />
            </div>
            <div className="flex-1">
              <h3 className="font-bold text-orange-900 text-base">Plan Limit Exceeded</h3>
              <p className="text-sm text-orange-700 mt-1">
                {isStudentOverLimit && isStaffOverLimit
                  ? `Your tenant has exceeded both student (${studentsUsed}/${currentPlan.limits.students}) and staff (${staffUsed}/${currentPlan.limits.staff}) limits.`
                  : isStudentOverLimit
                  ? `Your student count (${studentsUsed}) exceeds your active plan limit (${currentPlan.limits.students}).`
                  : isStaffOverLimit
                  ? `Your staff count (${staffUsed}) exceeds your active plan limit (${currentPlan.limits.staff}).`
                  : `Your monthly AI usage (${aiUsed}/${aiLimit}) has reached your plan allowance.`}
                {isStudentOverLimit || isStaffOverLimit
                  ? " All existing student and staff records remain fully accessible for viewing and management. However, creating or enrolling new records is blocked until you upgrade your plan."
                  : " All existing records and core school operations remain fully functional. Upgrade your subscription to unlock additional AI generation capacity."}
              </p>
            </div>
          </div>
        )}

        {!isQuotaExceeded && isAtPlanLimit && (
          <div className="bg-blue-50 border-2 border-blue-200 rounded-2xl p-5 flex items-start gap-4 shadow-sm">
            <div className="p-2 bg-blue-100 rounded-xl text-blue-600 shrink-0">
              <AlertCircle size={24} />
            </div>
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-blue-900 text-base">Plan Capacity Notice</h3>
                <span className="bg-blue-600 text-white text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full">
                  At Plan Limit
                </span>
              </div>
              <p className="text-sm text-blue-700 mt-1">
                {isAtStudentLimit && isAtStaffLimit
                  ? `Your tenant is at its plan ceiling for both students (${studentsUsed}/${currentPlan.limits.students}) and staff (${staffUsed}/${currentPlan.limits.staff}).`
                  : isAtStudentLimit
                  ? `Your student count (${studentsUsed}/${currentPlan.limits.students}) has reached your plan limit.`
                  : `Your staff count (${staffUsed}/${currentPlan.limits.staff}) has reached your plan limit.`}
                {" "}All existing records remain fully operational. To add more students or staff, please upgrade your subscription.
              </p>
            </div>
          </div>
        )}

        {/* Current Plan & Real Usage */}
        <div className="bg-gradient-to-br from-blue-900 to-indigo-800 text-white rounded-3xl p-8 shadow-lg">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8">
            <div>
              <p className="text-blue-200 font-bold mb-1">Active Plan</p>
              <h2 className="text-4xl font-black flex items-center gap-2 capitalize">
                <Zap className="text-yellow-400" /> {currentPlan.name}
              </h2>
              <p className="text-blue-300 text-sm mt-2">
                Rs. {currentPlan.price.toLocaleString()} / month &bull; Status: <span className="uppercase text-green-300 font-bold">{sub?.status || "Active"}</span>
              </p>
            </div>
            <button 
              onClick={() => showToast("Payment settings are managed through active Stripe billing.", "info")}
              className="mt-4 md:mt-0 bg-white text-blue-900 px-6 py-3 rounded-xl font-bold hover:bg-blue-50 transition shadow-md"
            >
              Billing Settings
            </button>
          </div>

          {/* Usage Meters */}
          <div className="space-y-6">
            <div>
              <div className="flex justify-between text-sm mb-2">
                <span className="font-medium text-blue-100">Students Usage Quota</span>
                <span className="font-bold text-white">
                  {isDashboardLoading && !dashboardData && !subData ? "..." : `${studentsUsed} / ${currentPlan.limits.students >= 999999 ? "Unlimited" : currentPlan.limits.students}`}
                </span>
              </div>
              <div className="w-full bg-blue-800/50 rounded-full h-3">
                <div 
                  className={`h-3 rounded-full transition-all ${studentUsagePercent > 90 ? 'bg-red-400' : 'bg-yellow-400'}`} 
                  style={{ width: `${studentUsagePercent}%` }} 
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-sm mb-2">
                <span className="font-medium text-blue-100">Staff Accounts Quota</span>
                <span className="font-bold text-white">
                  {isDashboardLoading && !dashboardData && !subData ? "..." : `${staffUsed} / ${currentPlan.limits.staff >= 999999 ? "Unlimited" : currentPlan.limits.staff}`}
                </span>
              </div>
              <div className="w-full bg-blue-800/50 rounded-full h-3">
                <div 
                  className={`h-3 rounded-full transition-all ${staffUsagePercent > 90 ? 'bg-red-400' : 'bg-green-400'}`} 
                  style={{ width: `${staffUsagePercent}%` }} 
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-sm mb-2">
                <span className="font-medium text-blue-100">Monthly AI Generation Quota</span>
                <span className="font-bold text-white">
                  {isSubLoading && !subData && !dashboardData ? "..." : `${aiUsed} / ${aiLimit} calls`}
                </span>
              </div>
              <div className="w-full bg-blue-800/50 rounded-full h-3">
                <div 
                  className={`h-3 rounded-full transition-all ${aiUsagePercent >= 100 ? 'bg-red-400' : aiUsagePercent > 80 ? 'bg-amber-400' : 'bg-purple-400'}`} 
                  style={{ width: `${aiUsagePercent}%` }} 
                />
              </div>
            </div>
          </div>
        </div>

        {/* Pricing Plans Table */}
        <div>
          <h3 className="text-xl font-black text-gray-900 mb-4 flex items-center gap-2">
            <TrendingUp className="text-green-600" /> Select Subscription Plan
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {BILLING_PLANS.map((plan) => {
              const isCurrent = plan.id === currentPlanId;
              return (
                <div 
                  key={plan.id} 
                  className={`bg-white border-2 rounded-3xl p-6 shadow-sm flex flex-col justify-between ${
                    isCurrent ? 'border-blue-600 ring-4 ring-blue-50' : 'border-gray-200 hover:border-blue-200'
                  }`}
                >
                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <h4 className="text-lg font-black text-gray-900 capitalize">{plan.name}</h4>
                      {isCurrent && (
                        <span className="bg-blue-100 text-blue-800 text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full">
                          Current
                        </span>
                      )}
                    </div>
                    <p className="text-3xl font-black text-gray-900 mt-2">
                      Rs {plan.price.toLocaleString()}
                      <span className="text-sm font-medium text-gray-500">/mo</span>
                    </p>
                    
                    <ul className="space-y-2.5 mt-6 mb-6">
                      <li className="flex items-center gap-2 text-xs font-bold text-gray-700">
                        <Check size={16} className="text-green-500 shrink-0" />
                        {plan.limits.students >= 999999 ? "Unlimited" : plan.limits.students} Students
                      </li>
                      <li className="flex items-center gap-2 text-xs font-bold text-gray-700">
                        <Check size={16} className="text-green-500 shrink-0" />
                        {plan.limits.staff >= 999999 ? "Unlimited" : plan.limits.staff} Staff Accounts
                      </li>
                      {plan.features.map((feat, idx) => (
                        <li key={idx} className="flex items-center gap-2 text-xs text-gray-600">
                          <Check size={14} className="text-blue-500 shrink-0" />
                          {feat}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    onClick={() => !isCurrent && handleUpgrade(plan.id)}
                    disabled={isCurrent || loadingPlan === plan.id}
                    className={`w-full py-3 rounded-2xl font-bold text-sm transition flex items-center justify-center gap-2 ${
                      isCurrent 
                        ? 'bg-gray-100 text-gray-400 cursor-not-allowed' 
                        : 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm'
                    }`}
                  >
                    {loadingPlan === plan.id ? (
                      <Loader2 className="animate-spin" size={18} />
                    ) : isCurrent ? (
                      "Active Plan"
                    ) : (
                      "Upgrade to " + plan.name
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Invoice & Payment History */}
        <div className="bg-white border border-gray-200 rounded-3xl shadow-sm overflow-hidden">
          <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText size={20} className="text-gray-600" />
              <h2 className="font-bold text-gray-800">Billing & Payment Invoices</h2>
            </div>
            <span className="text-xs font-medium text-gray-500">Automated Stripe invoicing</span>
          </div>
          <div className="p-8 text-center text-gray-400 text-sm">
            Subscription is managed via Stripe Checkout. Invoices and receipts are automatically emailed to your primary billing address upon successful renewal.
          </div>
        </div>
      </div>
    </RequirePermission>
  );
}
