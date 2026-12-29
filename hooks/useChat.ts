// hooks/useChat.ts
import { useEffect, useState } from "react";
import { collection, query, where, onSnapshot, orderBy, limitToLast } from "firebase/firestore";
import apiClient from "@/lib/api/client";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { logger } from "@/lib/logger/logger";

// 🔄 Real-time Chat Listener
export const useRealtimeChat = (otherUserId: string) => {
  const { user } = useAuth();
  const [messages, setMessages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user?.uid || !otherUserId) {
      setMessages([]);
      setLoading(false);
      return;
    }

    // Thread switch: clear stale messages and show the spinner again
    // (12 Dec 2026 audit — loading was never reset, so switches flashed
    // the previous thread / "No messages yet").
    setMessages([]);
    setLoading(true);

    // ایک منفرد Chat ID بنائیں (دونوں یوزرز کے IDs کو Sort کر کے)
    const chatId = [user.uid, otherUserId].sort().join("_");

    const q = query(
      collection(db, "chat_messages"),
      where("chatId", "==", chatId),
      where("tenantId", "==", user.tenantId),
      orderBy("createdAt", "asc"),
      // Bound the listener to the latest 100 messages — an unbounded
      // thread history re-downloads on every open.
      limitToLast(100)
    );

    // 🚀 Live Listener
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const msgs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setMessages(msgs);
      setLoading(false);
    }, (error) => {
      logger.error("Chat listener error:", { metadata: { error } });
      setLoading(false);
    });

    return () => unsubscribe();
  }, [user?.uid, otherUserId]);

  return { messages, loading };
};

// ✨ Send Message Mutation
export const useSendMessage = () => {
  const { user } = useAuth();

  const sendMessage = async (
    receiverId: string,
    text: string,
    meta?: { teacherId?: string; parentId?: string; studentId?: string }
  ) => {
    if (!user?.uid || !text.trim()) return;
    if (!receiverId && !meta?.studentId) {
      throw new Error("This parent has no portal account yet, so chat cannot reach them.");
    }

    // Audit 27 Dec 2026: client-side addDoc failed ("Failed to send
    // message", nothing persisted) — Firestore rules reject the write
    // for admin role spellings / missing receiver. Send through the
    // API route (Admin SDK) which validates and persists server-side;
    // the realtime listener still delivers it to both sides.
    await apiClient.post("/chat", {
      receiverId,
      text: text.trim(),
      teacherId: meta?.teacherId || user.uid,
      parentId: meta?.parentId || receiverId,
      studentId: meta?.studentId,
    });
  };

  return { sendMessage };
};
