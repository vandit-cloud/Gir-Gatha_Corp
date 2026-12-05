"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { ChevronDown, X } from "lucide-react";
import { toast } from "sonner";
import type { LegacyColumnDef as ColumnDef } from "@tanstack/react-table/legacy";
import { DataTable, type PaginationMeta } from "@/components/shared/data-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { bulkOutwardAction } from "@/lib/actions/stock-outward-actions";
import type { BulkOutwardOperation, BulkOutwardResult } from "@/lib/validators/stock-outward";

export type OutwardRow = {
  id: string;
  outwardNumber: string;
  date: string;
  department: string | null;
  project: string | null;
  location: string | null;
  kitchen: string | null;
  billingAddress: string | null;
  warehouseName: string;
  status: string;
  requestedByName: string;
  approvedByName: string | null;
};

const columns: ColumnDef<OutwardRow>[] = [
  {
    accessorKey: "outwardNumber",
    header: "Outward #",
    cell: ({ row }) => (
      <Link href={`/stock/outward/${row.original.id}`} className="font-medium hover:underline">
        {row.original.outwardNumber}
      </Link>
    ),
  },
  {
    accessorKey: "date",
    header: "Date",
    cell: ({ row }) => format(new Date(row.original.date), "dd MMM yyyy"),
  },
  {
    accessorKey: "department",
    header: "Department / Project",
    cell: ({ row }) =>
      [row.original.department, row.original.project].filter(Boolean).join(" / ") || "—",
  },
  {
    accessorKey: "location",
    header: "Location / Kitchen",
    cell: ({ row }) =>
      [row.original.location, row.original.kitchen].filter(Boolean).join(" / ") || "—",
  },
  {
    accessorKey: "billingAddress",
    header: "Billing Address",
    // Stored as multi-line "name\naddress\nGSTIN" — show the bill-to name, full text on hover.
    cell: ({ row }) => {
      const billing = row.original.billingAddress?.trim();
      if (!billing) return "—";
      return (
        <span title={billing} className="block max-w-[220px] truncate">
          {billing.split("\n")[0]}
        </span>
      );
    },
  },
  { accessorKey: "warehouseName", header: "Warehouse" },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => <StatusBadge status={row.original.status} />,
  },
  { accessorKey: "requestedByName", header: "Requested By" },
  {
    accessorKey: "approvedByName",
    header: "Approved By",
    cell: ({ row }) => row.original.approvedByName ?? "—",
  },
];

/** Menu order is the order of the workflow. `from` = statuses the option can act on. */
const BULK_OPTIONS: {
  operation: BulkOutwardOperation;
  label: string;
  from: string[];
  title: string;
  description: string;
  deductsStock: boolean;
}[] = [
  {
    operation: "submit",
    label: "Submit for approval",
    from: ["DRAFT"],
    title: "Submit for approval",
    description: "These drafts will move to Pending Approval. Stock is checked but not deducted.",
    deductsStock: false,
  },
  {
    operation: "approve",
    label: "Approve",
    from: ["PENDING_APPROVAL"],
    title: "Approve",
    description: "These outwards will be approved and can then be issued. Stock is not deducted yet.",
    deductsStock: false,
  },
  {
    operation: "issue",
    label: "Issue",
    from: ["APPROVED"],
    title: "Issue",
    description: "Stock will be deducted for every line of these outwards.",
    deductsStock: true,
  },
  {
    operation: "approveAndIssue",
    label: "Approve & Issue",
    from: ["DRAFT", "PENDING_APPROVAL", "APPROVED"],
    title: "Approve & Issue",
    description:
      "Each outward is taken through every remaining step (submit, approve, issue) in one go, and stock is deducted for every line.",
    deductsStock: true,
  },
];

export function OutwardListTable({
  data,
  pagination,
  canBulk = false,
}: {
  data: OutwardRow[];
  pagination: PaginationMeta;
  /** Super Admin only: tick boxes + the Bulk actions menu. */
  canBulk?: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pendingOption, setPendingOption] = useState<(typeof BULK_OPTIONS)[number] | null>(null);
  const [result, setResult] = useState<BulkOutwardResult | null>(null);
  const [isPending, startTransition] = useTransition();

  // Only rows on the current page count, so a page change never acts on rows no longer shown.
  const selectedRows = useMemo(() => data.filter((row) => selected.has(row.id)), [data, selected]);
  const allSelected = data.length > 0 && selectedRows.length === data.length;

  const tableColumns = useMemo<ColumnDef<OutwardRow>[]>(() => {
    if (!canBulk) return columns;
    const toggle = (id: string, on: boolean) =>
      setSelected((prev) => {
        const next = new Set(prev);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      });
    return [
      {
        id: "select",
        header: () => (
          <Checkbox
            aria-label="Select all outwards on this page"
            checked={allSelected ? true : selectedRows.length > 0 ? "indeterminate" : false}
            onCheckedChange={(on) => setSelected(on ? new Set(data.map((row) => row.id)) : new Set())}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            aria-label={`Select ${row.original.outwardNumber}`}
            checked={selected.has(row.original.id)}
            onCheckedChange={(on) => toggle(row.original.id, on === true)}
          />
        ),
      },
      ...columns,
    ];
  }, [canBulk, allSelected, selectedRows.length, selected, data]);

  // Oldest number first, the same order the server processes them in.
  const eligible = (option: (typeof BULK_OPTIONS)[number]) =>
    selectedRows
      .filter((row) => option.from.includes(row.status))
      .sort((a, b) => a.outwardNumber.localeCompare(b.outwardNumber));

  function runBulk() {
    if (!pendingOption) return;
    const option = pendingOption;
    const ids = eligible(option).map((row) => row.id);
    startTransition(async () => {
      const res = await bulkOutwardAction(ids, option.operation);
      setPendingOption(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setSelected(new Set());
      setResult(res.data);
      if (res.data.failed.length === 0) toast.success(`${option.label}: ${res.data.done.length} done.`);
      else toast.warning(`${option.label}: ${res.data.done.length} done, ${res.data.failed.length} skipped.`);
      router.refresh();
    });
  }

  const pendingEligible = pendingOption ? eligible(pendingOption) : [];
  const pendingSkipped = selectedRows.length - pendingEligible.length;

  return (
    <div className="space-y-3">
      {canBulk && selectedRows.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <span className="font-medium">{selectedRows.length} selected</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" disabled={isPending}>
                Bulk actions <ChevronDown className="ml-1 h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-56">
              {BULK_OPTIONS.map((option) => {
                const count = eligible(option).length;
                return (
                  <DropdownMenuItem
                    key={option.operation}
                    disabled={count === 0}
                    onSelect={() => {
                      setResult(null);
                      setPendingOption(option);
                    }}
                  >
                    {option.label}
                    <span className="ml-auto pl-4 tabular-nums text-muted-foreground">{count}</span>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} disabled={isPending}>
            Clear selection
          </Button>
        </div>
      )}

      {result && (result.done.length > 0 || result.failed.length > 0) && (
        <div
          className={`relative rounded-md border px-4 py-3 text-sm ${
            result.failed.length > 0 ? "border-amber-300 bg-amber-50 dark:bg-amber-950/30" : "border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30"
          }`}
        >
          <button
            type="button"
            aria-label="Dismiss"
            className="absolute right-2 top-2 text-muted-foreground hover:text-foreground"
            onClick={() => setResult(null)}
          >
            <X className="h-4 w-4" />
          </button>
          <p className="font-medium">
            {result.done.length} done{result.failed.length > 0 && `, ${result.failed.length} skipped`}
          </p>
          {result.done.length > 0 && <p className="mt-1 text-muted-foreground">{result.done.join(", ")}</p>}
          {result.failed.length > 0 && (
            <ul className="mt-2 list-disc space-y-0.5 pl-5">
              {result.failed.map((f) => (
                <li key={f.outwardNumber}>
                  <span className="font-medium">{f.outwardNumber}</span>: {f.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <DataTable
        columns={tableColumns}
        data={data}
        pagination={pagination}
        emptyTitle="No stock outward records found."
        emptyDescription="Create a new outward request to issue stock to a department or project."
      />

      <AlertDialog open={pendingOption !== null} onOpenChange={(open) => !open && !isPending && setPendingOption(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingOption?.title}: {pendingEligible.length} outward{pendingEligible.length === 1 ? "" : "s"}?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>{pendingOption?.description}</p>
                <p className="font-medium text-foreground">{pendingEligible.map((row) => row.outwardNumber).join(", ")}</p>
                {pendingSkipped > 0 && (
                  <p>
                    {pendingSkipped} other selected outward{pendingSkipped === 1 ? " is" : "s are"} not at the right step and
                    will be left as {pendingSkipped === 1 ? "it is" : "they are"}.
                  </p>
                )}
                {pendingOption?.deductsStock && (
                  <p>
                    This cannot be undone here; only a Super Admin cancellation puts the stock back. If an outward can&apos;t
                    go through (for example, not enough stock), it is skipped and the rest continue.
                  </p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Back</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                runBulk();
              }}
              disabled={isPending}
            >
              {isPending ? "Please wait..." : pendingOption?.label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
