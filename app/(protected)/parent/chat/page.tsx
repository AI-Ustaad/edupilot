"use client";
import { useState } from "react";
import { Send, User, Loader2 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useAuth } from "@/context/AuthContext";
import apiClient from "@/lib/api/client";
import { safeArray, safeObject } from "@/lib/api/safeResponse";

function formatTime(createdAt: any): string {
  if (!createdAt) return "";
  try {
    if (typeof createdAt === "string") {
      return new Date(createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
    if (typeof createdAt?.toDate === "function") {
      return createdAt.toDate().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
    if (typeof createdAt._seconds === "number") {
      return new Date(createdAt._seconds * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
  } catch {
    // fall through to empty
  }
  return "";
}

export default function ParentChatPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [input, setInput] = useState("");
  const [sendError, setSendError] = useState("");

  // Real history: messages where this parent is the parentId (both the
  // parent's own sends and the school's replies carry it).
  const { data: messages = [], isLoading } = useQuery({
    queryKey: ["parent-chat", user?.tenantId, user?.uid],
    queryFn: async () => safeArray(await apiClient.get(`/chat?parentId=${user?.uid}`)),
    enabled: !!user?.uid && user?.role === "parent",
    // Pick up school replies without a manual reload.
    refetchInterval: 15000,
    // A failed history load must surface fast, not spin through retries
    // (29 Dec 2026: prolonged spinner hid the parent's own messages).
    retry: false,
  });

  const sendMutation = useMutation({
    mutationFn: async (text: string) => apiClient.post("/chat", { text }),
    onSuccess: (res: any) => {
      setInput("");
      setSendError("");
      // Show the persisted message immediately from the POST response,
      // then refetch history to reconcile.
      const saved = safeObject(res);
      if (saved?.id) {
        queryClient.setQueryData(["parent-chat", user?.tenantId, user?.uid], (old: any) => {
          const list = Array.isArray(old) ? old : [];
          return list.some((m: any) => m.id === saved.id)
            ? list
            : [...list, { id: saved.id, text: saved.text, senderId: user?.uid, createdAt: saved.createdAt }];
        });
      }
      queryClient.invalidateQueries({ queryKey: ["parent-chat", user?.tenantId, user?.uid] });
    },
    onError: () => setSendError("Failed to send message. Please try again."),
  });

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || sendMutation.isPending) return;
    await sendMutation.mutateAsync(input.trim());
  };

  return (
    <RequirePermission permissions={[PERMISSIONS.parents.view]}>
      <div className="max-w-4xl mx-auto p-4 md:p-6 h-[85vh] flex flex-col">
        <div className="bg-white border-b p-4 rounded-t-2xl flex items-center gap-3">
          <div className="w-10 h-10 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center">
            <User size={20} />
          </div>
          <div>
            <h1 className="font-bold text-gray-900">School Administration</h1>
            <p className="text-xs text-gray-500 font-bold">Replies during school hours</p>
          </div>
        </div>

        <div className="flex-1 bg-gray-50 p-4 overflow-y-auto space-y-4 border-x border-gray-200">
          {isLoading ? (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="animate-spin text-blue-500" size={28} />
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex items-center justify-center text-gray-400 font-medium">
              Start a conversation with the school...
            </div>
          ) : (
            messages.map((msg: any, i: number) => (
              <div key={msg.id || i} className={`flex ${msg.senderId === user?.uid ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[75%] p-3 rounded-2xl ${msg.senderId === user?.uid ? "bg-blue-600 text-white rounded-br-none" : "bg-white border border-gray-200 text-gray-800 rounded-bl-none"}`}>
                  <p className="text-sm">{msg.text}</p>
                  <p className={`text-[10px] mt-1 text-right ${msg.senderId === user?.uid ? "text-blue-200" : "text-gray-400"}`}>{formatTime(msg.createdAt)}</p>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="bg-white p-4 border rounded-b-2xl">
          {sendError && <p className="text-sm text-red-500 mb-2 font-medium">{sendError}</p>}
          <form onSubmit={sendMessage} className="flex gap-2">
            <input
              type="text"
              value={input}
              onChange={e => setInput(e.target.value)}
              placeholder="Type your message..."
              className="flex-1 bg-gray-50 border border-gray-300 rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button type="submit" disabled={sendMutation.isPending || !input.trim()} className="bg-blue-600 hover:bg-blue-700 text-white p-3 rounded-xl transition disabled:opacity-50">
              {sendMutation.isPending ? <Loader2 className="animate-spin" size={20} /> : <Send size={20} />}
            </button>
          </form>
        </div>
      </div>
    </RequirePermission>
  );
}
