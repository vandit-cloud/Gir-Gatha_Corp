"use client";

import { useMemo } from "react";
import type { LegacyColumnDef as ColumnDef } from "@tanstack/react-table/legacy";
import Link from "next/link";
import { format } from "date-fns";
import { DataTable, type PaginationMeta } from "@/components/shared/data-table";
import { Badge } from "@/components/ui/badge";
import { WASTAGE_SOURCE_LABELS } from "@/lib/validators/wastage";

export type WastageRow = {
  id: string;
  wastageNumber: string;
  date: string;
  stage: string;
  itemName: string;
  itemUnit: string;
  warehouseName: string | null;
  vendorName: string | null;
  inwardId: string | null;
  inwardNumber: string | null;
  quantity: number;
};

export function WastageTable({ rows, pagination }: { rows: WastageRow[]; pagination: PaginationMeta }) {
  const columns = useMemo<ColumnDef<WastageRow>[]>(
    () => [
      {
        accessorKey: "date",
        header: "Date",
        cell: ({ row }) => format(new Date(row.original.date), "dd MMM yyyy"),
      },
      { accessorKey: "wastageNumber", header: "Wastage #" },
      {
        id: "source",
        header: "Source",
        cell: ({ row }) => (
          <Badge variant="secondary">{WASTAGE_SOURCE_LABELS[row.original.stage] ?? row.original.stage}</Badge>
        ),
      },
      { accessorKey: "itemName", header: "Item" },
      {
        accessorKey: "quantity",
        header: "Quantity",
        cell: ({ row }) => {
          const { quantity, itemUnit, stage } = row.original;
          // Inward rows are changes to an inward's Wastage box, so they carry a sign (+10 / -3).
          const sign = stage === "INWARD" && quantity > 0 ? "+" : "";
          return `${sign}${quantity.toLocaleString()} ${itemUnit}`;
        },
      },
      {
        accessorKey: "inwardNumber",
        header: "Inward",
        cell: ({ row }) =>
          row.original.inwardId ? (
            <Link href={`/stock/inward/${row.original.inwardId}`} className="underline-offset-4 hover:underline">
              {row.original.inwardNumber}
            </Link>
          ) : (
            "—"
          ),
      },
      {
        accessorKey: "vendorName",
        header: "Vendor",
        cell: ({ row }) => row.original.vendorName ?? "—",
      },
      {
        accessorKey: "warehouseName",
        header: "Warehouse",
        cell: ({ row }) => row.original.warehouseName ?? "—",
      },
    ],
    [],
  );

  return (
    <DataTable
      columns={columns}
      data={rows}
      pagination={pagination}
      emptyTitle="No wastage records found."
      emptyDescription="Wastage entered on inwards, warehouse disposals and sorting-floor waste will appear here."
    />
  );
}
