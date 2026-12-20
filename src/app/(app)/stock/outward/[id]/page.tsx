import { notFound } from "next/navigation";
import { format } from "date-fns";
import { formatDateTimeIST } from "@/lib/format-datetime";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { OutwardStatusActions } from "@/components/stock-outward/outward-status-actions";
import { OutwardAttachments } from "@/components/stock-outward/outward-attachments";

export const metadata = { title: "Stock Outward Detail" };

export default async function StockOutwardDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePermission("STOCK_OUTWARD_VIEW");
  const { id } = await params;

  const outward = await prisma.stockOutward.findUnique({
    where: { id },
    include: {
      warehouse: true,
      vehicle: true,
      driver: true,
      requestedBy: true,
      approvedBy: true,
      cancelledBy: true,
      items: { include: { item: true }, orderBy: { id: "asc" } },
      attachments: { include: { uploadedBy: true }, orderBy: { uploadedAt: "desc" } },
      approvals: {
        include: { requestedBy: true, decidedBy: true },
        orderBy: { requestedAt: "desc" },
      },
    },
  });

  if (!outward) notFound();

  const canEdit = hasPermission(user, "STOCK_OUTWARD_EDIT");
  const canApprove = hasPermission(user, "STOCK_OUTWARD_APPROVE");
  const canPrint = hasPermission(user, "STOCK_OUTWARD_PRINT");
  const canDelete = user.roleName === "Super Admin" && hasPermission(user, "STOCK_OUTWARD_ARCHIVE");
  const canCancelIssued = user.roleName === "Super Admin" && canEdit;

  return (
    <div className="space-y-6">
      <PageHeader
        title={outward.outwardNumber}
        description={`Stock Outward · Created ${formatDateTimeIST(outward.createdAt)}`}
        actions={
          <OutwardStatusActions
            outwardId={outward.id}
            status={outward.status}
            canEdit={canEdit}
            canApprove={canApprove}
            canPrint={canPrint}
            canDelete={canDelete}
            canCancelIssued={canCancelIssued}
            stockReturned={outward.cancelReturnedStock}
          />
        }
      />

      {outward.status === "CANCELLED" && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <p className="font-semibold text-destructive">
            CANCELLED
            {outward.cancelledAt && <> on {formatDateTimeIST(outward.cancelledAt)}</>}
            {outward.cancelledBy && <> by {outward.cancelledBy.name}</>}
          </p>
          {outward.cancelReason && <p className="mt-1">Reason: {outward.cancelReason}</p>}
          {outward.cancelReturnedStock && (
            <p className="mt-1 text-muted-foreground">
              This outward had been issued. Its stock was put back into {outward.warehouse.name} when it was cancelled.
            </p>
          )}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Details</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Detail label="Status">
            <StatusBadge status={outward.status} />
          </Detail>
          <Detail label="Date">{format(outward.date, "dd MMM yyyy")}</Detail>
          <Detail label="Department">{outward.department ?? "—"}</Detail>
          <Detail label="Project">{outward.project ?? "—"}</Detail>
          <Detail label="Warehouse">{outward.warehouse.name}</Detail>
          <Detail label="Destination">{outward.destination ?? "—"}</Detail>
          <Detail label="Order ID">{outward.orderReference ?? "—"}</Detail>
          <Detail label="Seal No">{outward.sealNumber ?? "—"}</Detail>
          {/* The outward's location is the summary of its line locations. */}
          <Detail label="Locations">{outward.location ?? "—"}</Detail>
          <Detail label="Kitchen">{outward.kitchen ?? "—"}</Detail>
          <Detail label="Crates / Set Temp">
            {[outward.crates?.toString(), outward.setTemp].filter(Boolean).join(" / ") || "—"}
          </Detail>
          <Detail label="Billing Address" className="sm:col-span-2">
            <span className="whitespace-pre-line">{outward.billingAddress ?? "—"}</span>
          </Detail>
          <Detail label="Delivery Address" className="sm:col-span-2">
            <span className="whitespace-pre-line">{outward.deliveryAddress ?? "—"}</span>
          </Detail>
          <Detail label="Receiver">{outward.receiver ?? "—"}</Detail>
          <Detail label="Purpose">{outward.purpose ?? "—"}</Detail>
          <Detail label="Vehicle">{outward.vehicle?.vehicleNumber ?? "—"}</Detail>
          <Detail label="Driver">{outward.driver?.fullName ?? "—"}</Detail>
          <Detail label="Requested By">{outward.requestedBy.name}</Detail>
          <Detail label="Approved By">{outward.approvedBy?.name ?? "—"}</Detail>
          <Detail label="Remarks" className="sm:col-span-2 lg:col-span-4">
            {outward.remarks ?? "—"}
          </Detail>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Line Items</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Location</TableHead>
                  <TableHead>Item</TableHead>
                  <TableHead className="text-right">Available (at request)</TableHead>
                  <TableHead>Requested Qty</TableHead>
                  <TableHead>Unit</TableHead>
                  <TableHead>Batch #</TableHead>
                  <TableHead>Serial #</TableHead>
                  <TableHead>Crates</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {outward.items.map((line) => (
                  <TableRow key={line.id}>
                    <TableCell>{line.location ?? "—"}</TableCell>
                    <TableCell>
                      <p className="font-medium">{line.item.name}</p>
                      <p className="text-xs text-muted-foreground">{line.item.sku}</p>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {Number(line.availableQtySnapshot).toLocaleString()}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {Number(line.requestedQty).toLocaleString()}
                    </TableCell>
                    <TableCell>{line.unit}</TableCell>
                    <TableCell>{line.batchNumber ?? "—"}</TableCell>
                    <TableCell>{line.serialNumber ?? "—"}</TableCell>
                    <TableCell className="tabular-nums">{line.crates ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {outward.approvals.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Approval History</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {outward.approvals.map((approval) => (
                <li key={approval.id} className="rounded-md border px-3 py-2">
                  <div className="flex items-center justify-between">
                    <span>
                      Requested by <strong>{approval.requestedBy.name}</strong> on{" "}
                      {format(approval.requestedAt, "dd MMM yyyy HH:mm")}
                    </span>
                    <StatusBadge status={approval.decision} />
                  </div>
                  {approval.decidedBy && approval.decidedAt && (
                    <p className="mt-1 text-muted-foreground">
                      Decided by {approval.decidedBy.name} on{" "}
                      {format(approval.decidedAt, "dd MMM yyyy HH:mm")}
                      {approval.comment ? ` — "${approval.comment}"` : ""}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Attachments</CardTitle>
        </CardHeader>
        <CardContent>
          <OutwardAttachments
            outwardId={outward.id}
            canUpload={canEdit}
            attachments={outward.attachments.map((a) => ({
              id: a.id,
              fileName: a.fileName,
              uploadedAt: a.uploadedAt.toISOString(),
              uploadedByName: a.uploadedBy.name,
              sizeBytes: a.sizeBytes,
            }))}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function Detail({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="font-medium">{children}</div>
    </div>
  );
}
