"use client";
import React, { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Loader2, AlertCircle } from "lucide-react";
import apiClient from "@/lib/api/client";
import { safeArray, safeObject } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";
import { TableSkeleton } from "@/components/Skeletons";

// Parent portal: only this parent's own children's issued books.
// The API scopes by the parent's linked children, so nothing else can
// appear here. Overdue is a status only — the school has no fines.
function formatDate(raw: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw || "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : raw || "—";
}

export default function ParentLibraryPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  const { data, isLoading, isError } = useQuery({
    queryKey: ["parent-library", tenantId],
    queryFn: async () => safeObject(await apiClient.get("/parents/library")),
  });
  const loans: any[] = safeArray((data as any)?.data ?? data);

  const byChild = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const loan of loans) {
      const key = loan.studentId as string;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(loan);
    }
    return [...map.entries()].map(([studentId, childLoans]) => ({
      studentId,
      studentName: childLoans[0]?.studentName || "Student",
      loans: childLoans,
    }));
  }, [loans]);

  if (isLoading) {
    return (
      <div className="p-6">
        <TableSkeleton />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-6 text-center text-red-500 flex flex-col items-center gap-2">
        <AlertCircle size={32} />
        <p>Failed to load library books.</p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
        <BookOpen size={24} /> Library Books
      </h1>
      <p className="text-sm text-gray-600 -mt-3">Books currently issued to your children, with due dates.</p>

      {byChild.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm flex flex-col items-center gap-3">
          <BookOpen size={48} className="text-gray-300" />
          <p className="font-medium">No books issued to your children right now.</p>
        </div>
      ) : (
        byChild.map((child) => (
          <div key={child.studentId} className="bg-white border border-gray-200 rounded-2xl shadow-sm p-4 space-y-3">
            <h2 className="font-bold text-lg">{child.studentName}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2 pr-2">Book</th>
                    <th className="py-2 pr-2">Issued</th>
                    <th className="py-2 pr-2">Due</th>
                    <th className="py-2 pr-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {child.loans.map((l: any) => (
                    <tr key={l.id} className="border-b last:border-0">
                      <td className="py-2 pr-2 font-medium">{l.bookTitle}</td>
                      <td className="py-2 pr-2">{formatDate(l.issuedAt)}</td>
                      <td className="py-2 pr-2">{formatDate(l.dueDate)}</td>
                      <td className="py-2 pr-2">
                        {l.status === "returned" ? (
                          <span className="bg-gray-100 text-gray-700 px-2 py-0.5 rounded text-xs font-semibold">Returned {formatDate(l.returnedAt)}</span>
                        ) : l.isOverdue ? (
                          <span className="bg-red-100 text-red-800 px-2 py-0.5 rounded text-xs font-semibold">Overdue {l.daysOverdue}d — please return</span>
                        ) : (
                          <span className="bg-green-100 text-green-800 px-2 py-0.5 rounded text-xs font-semibold">Issued</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
