"use client";

/**
 * Toolchain proof component (27 Dec 2026) — NOT mounted on any page.
 * Exercises the newly installed libraries at type level so
 * `tsc --noEmit` / `next build` prove they resolve against
 * Next 14.2 + React 18 + Tailwind 3.4. Adopt page-by-page from here;
 * do not big-bang rewrite existing pages.
 */
import * as React from "react";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Select from "@radix-ui/react-select";
import * as Tabs from "@radix-ui/react-tabs";
import * as Tooltip from "@radix-ui/react-tooltip";
import { Label } from "@radix-ui/react-label";
import { Separator } from "@radix-ui/react-separator";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import { DayPicker } from "react-day-picker";
import { format } from "date-fns";
import { parseAsString, useQueryState } from "nuqs";
import { toast, Toaster } from "sonner";
import { Card as TremorCard, Metric, Text } from "@tremor/react";
import Dexie, { type Table } from "dexie";
import ExcelJS from "exceljs";
import * as echarts from "echarts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

// Dexie: offline draft store shape (sync design still to be done).
interface DraftRow {
  id?: number;
  key: string;
  payload: string;
  updatedAt: number;
}
class EduPilotDraftsDB extends Dexie {
  drafts!: Table<DraftRow, number>;
  constructor() {
    super("edupilot-drafts");
    this.version(1).stores({ drafts: "++id, key, updatedAt" });
  }
}
export const draftsDb = new EduPilotDraftsDB();

// ExcelJS: replacement path for the stale `xlsx` export utils.
export async function buildWorkbookBuffer(
  rows: Record<string, unknown>[]
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Export");
  if (rows.length > 0) {
    ws.columns = Object.keys(rows[0]).map((key) => ({ header: key, key }));
    rows.forEach((row) => ws.addRow(row));
  }
  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}

// ECharts: lazy-load at call sites; here only the type/init surface.
export function initFeeChart(el: HTMLDivElement): echarts.ECharts {
  const chart = echarts.init(el);
  chart.setOption({
    xAxis: { type: "category", data: ["Apr", "May", "Jun"] },
    yAxis: { type: "value" },
    series: [{ type: "bar", data: [0, 0, 0] }],
  });
  return chart;
}

const formSchema = z.object({
  name: z.string().min(1, "Name is required"),
});
type FormValues = z.infer<typeof formSchema>;

interface StudentRow {
  name: string;
  roll: number;
}
const columnHelper = createColumnHelper<StudentRow>();
const columns = [
  columnHelper.accessor("name", { header: "Name" }),
  columnHelper.accessor("roll", { header: "Roll" }),
];

export default function ToolchainProof() {
  const [search, setSearch] = useQueryState(
    "q",
    parseAsString.withDefault("")
  );
  const [selected, setSelected] = React.useState<Date | undefined>();
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: "" },
  });
  const data = React.useMemo<StudentRow[]>(
    () => [{ name: "Example", roll: 1 }],
    []
  );
  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });
  const parentRef = React.useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: data.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 36,
  });

  return (
    <Tooltip.Provider>
      <div className="space-y-4 p-4">
        {/* Sonner proof only — existing react-hot-toast stays wired. */}
        <Toaster richColors position="top-right" />
        <TremorCard>
          <Text>Collected (proof)</Text>
          <Metric>Rs 0</Metric>
        </TremorCard>
        <Card>
          <CardHeader>
            <CardTitle>Toolchain proof — {format(new Date(), "yyyy-MM-dd")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Tabs.Root defaultValue="table">
              <Tabs.List>
                <Tabs.Trigger value="table">Table</Tabs.Trigger>
                <Tabs.Trigger value="calendar">Calendar</Tabs.Trigger>
              </Tabs.List>
              <Tabs.Content value="table">
                <div ref={parentRef} className="max-h-64 overflow-auto">
                  <div
                    style={{ height: virtualizer.getTotalSize() }}
                    className="relative"
                  >
                    <table>
                      <tbody>
                        {table.getRowModel().rows.map((row) => (
                          <tr key={row.id}>
                            {row.getVisibleCells().map((cell) => (
                              <td key={cell.id}>
                                {flexRender(
                                  cell.column.columnDef.cell,
                                  cell.getContext()
                                )}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </Tabs.Content>
              <Tabs.Content value="calendar">
                <FullCalendar
                  plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
                  initialView="dayGridMonth"
                />
                <DayPicker
                  mode="single"
                  selected={selected}
                  onSelect={setSelected}
                />
              </Tabs.Content>
            </Tabs.Root>
            <Separator />
            <form
              onSubmit={form.handleSubmit(() => toast.success("Saved"))}
              className="space-y-2"
            >
              <Label htmlFor="proof-name">Name</Label>
              <Input id="proof-name" {...form.register("name")} />
              <Input
                aria-label="Search"
                value={search}
                onChange={(e) => void setSearch(e.target.value)}
              />
              <Select.Root>
                <Select.Trigger aria-label="Class">
                  <Select.Value placeholder="Class" />
                </Select.Trigger>
                <Select.Portal>
                  <Select.Content>
                    <Select.Viewport>
                      <Select.Item value="9a">
                        <Select.ItemText>9-A</Select.ItemText>
                      </Select.Item>
                    </Select.Viewport>
                  </Select.Content>
                </Select.Portal>
              </Select.Root>
              <Button type="submit">Save</Button>
            </form>
            <Dialog.Root>
              <Dialog.Trigger asChild>
                <Button variant="outline">Open dialog</Button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 bg-black/50" />
                <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-lg bg-white p-6">
                  <Dialog.Title>Proof dialog</Dialog.Title>
                  <Dialog.Description>Radix dialog surface.</Dialog.Description>
                  <Dialog.Close asChild>
                    <Button variant="ghost">Close</Button>
                  </Dialog.Close>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <Button variant="secondary">Menu</Button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content className="rounded-md border bg-white p-1 shadow">
                  <DropdownMenu.Item className="px-2 py-1">Edit</DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <Button variant="ghost">Hover</Button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content className="rounded bg-slate-900 px-2 py-1 text-white">
                  Proof tooltip
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          </CardContent>
        </Card>
      </div>
    </Tooltip.Provider>
  );
}
