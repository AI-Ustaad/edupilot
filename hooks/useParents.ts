// hooks/useParents.ts
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeArray, safeObject } from "@/lib/api/safeResponse";
import { QueryKeys } from "@/lib/api/queryKeys";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";

// 🔄 Fetch Parent Dashboard Data (Children List with Metrics)
export const useParentDashboard = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  return useQuery({
    queryKey: ["parents", tenantId, "dashboard"],
    queryFn: async () => {
      const res = await apiClient.get("/parents/dashboard");
      return safeArray(res);
    },
    enabled: !!tenantId && tenantId !== "unknown" && user?.role === 'parent',
  });
};

// 🔄 Fetch Own Profile (Parent, batch 3 item 3) — account fields +
// linked children. Scoped server-side to the session parent only.
export interface ParentChildSummary {
  id: string;
  fullName: string;
  classGrade: string;
  section: string;
  rollNumber: string | number | null;
}

export interface ParentProfile {
  name: string;
  email: string | null;
  phone: string | null;
  children: ParentChildSummary[];
}

export const useParentProfile = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  return useQuery({
    queryKey: ["parents", tenantId, "profile"],
    queryFn: async (): Promise<ParentProfile> => {
      const res = await apiClient.get("/parents/profile");
      return safeObject(res) as ParentProfile;
    },
    enabled: !!tenantId && tenantId !== "unknown" && user?.role === "parent",
  });
};

// 🔄 Fetch One Linked Child's Profile (Parent, batch 3 item 4).
// Server answers 404 for any student not linked to the session
// parent, so the page shows a plain not-found state.
export interface ParentChildProfile extends ParentChildSummary {
  guardian: {
    name: string | null;
    relation: string | null;
    phone: string | null;
    email: string | null;
  };
  emergencyContactPhone: string | null;
  healthSummary: {
    bloodGroup: string | null;
    allergies: string[];
    chronicConditions: string[];
    emergencyContacts: { name: string; relation?: string; phone: string }[];
  } | null;
}

export const useParentChild = (studentId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  return useQuery({
    queryKey: ["parents", tenantId, "child", studentId || "none"],
    queryFn: async (): Promise<ParentChildProfile> => {
      const res = await apiClient.get(`/parents/child/${studentId}`);
      return safeObject(res) as ParentChildProfile;
    },
    enabled:
      !!studentId &&
      !!tenantId &&
      tenantId !== "unknown" &&
      user?.role === "parent",
    retry: false,
  });
};

// 🔄 Fetch Own Children's Transport (Parent) — route / stop / driver per child.
// Scoped server-side: the API only ever returns the caller's own children.
export const useParentTransport = (studentId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  return useQuery({
    queryKey: ["parents", tenantId, "transport", studentId || "all"],
    queryFn: async () => {
      const qs = studentId ? `?studentId=${studentId}` : "";
      const res = await apiClient.get(`/parents/transport${qs}`);
      return safeArray(res);
    },
    enabled: !!tenantId && tenantId !== "unknown" && user?.role === 'parent',
  });
};

// 🔄 Fetch Child Attendance History (Parent)
export const useParentAttendance = (studentId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  return useQuery({
    queryKey: ["parents", tenantId, "attendance", studentId || "all"],
    queryFn: async () => {
      const qs = studentId ? `?studentId=${studentId}` : "";
      const res = await apiClient.get(`/parents/attendance${qs}`);
      return safeArray(res);
    },
    enabled: !!tenantId && tenantId !== "unknown" && user?.role === 'parent',
  });
};

// 🔄 Fetch Child Results / Marks (Parent)
export const useParentResults = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  return useQuery({
    queryKey: ["parents", tenantId, "results"],
    queryFn: async () => {
      const res = await apiClient.get("/parents/results");
      return safeArray(res);
    },
    enabled: !!tenantId && tenantId !== "unknown" && user?.role === 'parent',
  });
};

// 🔄 Fetch Child Fee History + Receipts (Parent)
export const useParentFees = (studentId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  return useQuery({
    queryKey: ["parents", tenantId, "fees", studentId || "all"],
    queryFn: async () => {
      const qs = studentId ? `?studentId=${studentId}` : "";
      const res = await apiClient.get(`/parents/fees${qs}`);
      return safeArray(res);
    },
    enabled: !!tenantId && tenantId !== "unknown" && user?.role === 'parent',
  });
};

// 🔄 Fetch Child Timetable (Parent — server-filtered to the child's class)
export const useParentTimetable = (studentId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  return useQuery({
    queryKey: ["parents", tenantId, "timetable", studentId || "all"],
    queryFn: async () => {
      const qs = studentId ? `?studentId=${studentId}` : "";
      const res = await apiClient.get(`/parents/timetable${qs}`);
      return safeArray(res);
    },
    enabled: !!tenantId && tenantId !== "unknown" && user?.role === 'parent',
  });
};

// 🔄 Fetch Child Homework (Parent — server-filtered to the child's class)
export const useParentHomework = (studentId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  return useQuery({
    queryKey: ["parents", tenantId, "homework", studentId || "all"],
    queryFn: async () => {
      const qs = studentId ? `?studentId=${studentId}` : "";
      const res = await apiClient.get(`/parents/homework${qs}`);
      return safeArray(res);
    },
    enabled: !!tenantId && tenantId !== "unknown" && user?.role === 'parent',
  });
};

// 🔄 Fetch Child Transcripts + GPA (Parent, Top 10 #5)
export const useParentTranscripts = (studentId?: string, term?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  return useQuery({
    queryKey: ["parents", tenantId, "transcripts", studentId || "all", term || "all"],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (studentId) params.set("studentId", studentId);
      if (term) params.set("term", term);
      const qs = params.toString();
      const res = await apiClient.get(`/parents/transcripts${qs ? `?${qs}` : ""}`);
      return safeArray(res);
    },
    enabled: !!tenantId && tenantId !== "unknown" && user?.role === 'parent',
  });
};

// 🔄 Fetch Child Assignments with per-assignment status (LMS #6)
export const useParentAssignments = (studentId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  return useQuery({
    queryKey: ["parents", tenantId, "assignments", studentId || "all"],
    queryFn: async () => {
      const qs = studentId ? `?studentId=${studentId}` : "";
      const res = await apiClient.get(`/parents/assignments${qs}`);
      return safeArray(res);
    },
    enabled: !!tenantId && tenantId !== "unknown" && user?.role === 'parent',
  });
};

// 🔄 Fetch Child Online Exams with attempt + submission status (LMS #6)
export const useParentExams = (studentId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  return useQuery({
    queryKey: ["parents", tenantId, "exams", studentId || "all"],
    queryFn: async () => {
      const qs = studentId ? `?studentId=${studentId}` : "";
      const res = await apiClient.get(`/parents/exams${qs}`);
      return safeArray(res);
    },
    enabled: !!tenantId && tenantId !== "unknown" && user?.role === 'parent',
  });
};

// 🔄 Fetch All Parents (Admin)
export const useParents = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: QueryKeys.parents(tenantId),
    queryFn: async () => safeArray(await apiClient.get("/admin/parents")),
    enabled: !!tenantId && tenantId !== "unknown",
  });
};

// ➕ Create Parent (Admin)
export const useCreateParent = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: { email: string; password: string; fullName: string; phone?: string; studentIds: string[] }) =>
      apiClient.post("/admin/parents", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QueryKeys.parents(tenantId) });
      showToast("Parent created successfully!", "success");
    },
    // F1: the API returns a specific reason for the common failures
    // (duplicate email 409, disabled Email/Password provider 400) — show
    // it instead of the generic toast, so the admin knows what to fix.
    // Anything without a server message still falls back to the generic.
    onError: (error: any) => {
      const serverMessage =
        error?.response?.data?.message || error?.response?.data?.error;
      showToast(
        typeof serverMessage === "string" && serverMessage.trim()
          ? serverMessage
          : "Failed to create parent.",
        "error"
      );
    },
  });
};

// 🗑️ Delete Parent (Admin)
export const useDeleteParent = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (parentId: string) =>
      apiClient.delete(`/admin/parents/${parentId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QueryKeys.parents(tenantId) });
      showToast("Parent deleted successfully!", "success");
    },
    onError: () => showToast("Failed to delete parent.", "error"),
  });
};


// 🔑 Reset Parent Password (Admin, item 9)
// The admin enters the new password in the dialog; the API never returns
// a secret, so there is nothing to display or store client-side beyond
// the form state the page clears on close.
export const useResetParentPassword = () => {
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (data: { parentId: string; password: string }) =>
      apiClient.post(`/admin/parents/${data.parentId}/reset-password`, {
        password: data.password,
      }),
    onSuccess: () => {
      showToast("Parent password reset successfully!", "success");
    },
    onError: (error: any) => {
      const serverMessage =
        error?.response?.data?.message || error?.response?.data?.error;
      showToast(
        typeof serverMessage === "string" && serverMessage.trim()
          ? serverMessage
          : "Failed to reset parent password.",
        "error"
      );
    },
  });
};
