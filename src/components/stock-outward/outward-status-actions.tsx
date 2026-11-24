"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { RejectDialog } from "@/components/shared/reject-dialog";
import { Ban, Pencil, Printer, Trash2 } from "lucide-react";
import {
  submitOutwardForApprovalAction,
  approveOutwardAction,
  rejectOutwardAction,
  issueOutwardAction,
  cancelOutwardAction,
  deleteOutwardAction,
} from "@/lib/actions/stock-outward-actions";

type OutwardStatusValue =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "ISSUED"
  | "REJECTED"
  | "CANCELLED";

export function OutwardStatusActions({
  outwardId,
  status,
  canEdit,
  canApprove,
  canPrint,
  canDelete,
  canCancelIssued,
  stockReturned = false,
}: {
  outwardId: string;
  status: OutwardStatusValue;
  canEdit: boolean;
  canApprove: boolean;
  canPrint: boolean;
  /** Super Admin only — permanently delete an outward that never issued stock. */
  canDelete: boolean;
  /** Super Admin only — cancel an ISSUED outward and put its stock back. */
  canCancelIssued: boolean;
  /** Cancelled after issue: kept as a record, so no Delete. */
  stockReturned?: boolean;
}) {
  const router = useRouter();
  const refresh = () => router.refresh();
  const isTerminal = status === "ISSUED" || status === "REJECTED" || status === "CANCELLED";

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canPrint && (
        <Button variant="outline" asChild>
          <Link href={`/stock/outward/${outwardId}/print`}>
            <Printer className="mr-2 h-4 w-4" /> Print
          </Link>
        </Button>
      )}

      {status === "DRAFT" && canEdit && (
        <>
          <Button variant="outline" asChild>
            <Link href={`/stock/outward/${outwardId}/edit`}>
              <Pencil className="mr-2 h-4 w-4" /> Edit
            </Link>
          </Button>
          <ConfirmDialog
            trigger={<Button>Submit for Approval</Button>}
            title="Submit outward request for approval?"
            description="This request will move to Pending Approval before stock can be issued."
            confirmLabel="Submit"
            onConfirm={() => submitOutwardForApprovalAction(outwardId)}
            onSuccess={refresh}
          />
        </>
      )}

      {status === "PENDING_APPROVAL" && canApprove && (
        <>
          <ConfirmDialog
            trigger={<Button>Approve</Button>}
            title="Approve this outward request?"
            description="Approving allows this request to be issued, which will deduct stock."
            confirmLabel="Approve"
            onConfirm={() => approveOutwardAction(outwardId)}
            onSuccess={refresh}
          />
          <RejectDialog
            trigger={<Button variant="outline">Reject</Button>}
            title="Reject this outward request?"
            description="The request will be marked as rejected and no stock will be issued."
            onConfirm={(comment) => rejectOutwardAction(outwardId, comment)}
            onSuccess={refresh}
          />
        </>
      )}

      {status === "APPROVED" && canEdit && (
        <>
          <Button variant="outline" asChild>
            <Link href={`/stock/outward/${outwardId}/edit`}>
              <Pencil className="mr-2 h-4 w-4" /> Edit
            </Link>
          </Button>
          <ConfirmDialog
            trigger={<Button>Issue Stock</Button>}
            title="Issue stock for this request?"
            description="This will deduct stock for every line item and record it in the inventory ledger. This cannot be undone."
            confirmLabel="Issue Stock"
            onConfirm={() => issueOutwardAction(outwardId)}
            onSuccess={refresh}
          />
        </>
      )}

      {status === "ISSUED" && canEdit && (
        <Button variant="outline" asChild>
          <Link href={`/stock/outward/${outwardId}/edit`}>
            <Pencil className="mr-2 h-4 w-4" /> Edit
          </Link>
        </Button>
      )}

      {status !== "APPROVED" && status !== "ISSUED" && !stockReturned && canDelete && (
        <ConfirmDialog
          trigger={
            <Button variant="outline" className="text-destructive hover:text-destructive">
              <Trash2 className="mr-2 h-4 w-4" /> Delete
            </Button>
          }
          title="Delete this outward request?"
          description="This outward, its line items, attachments and approval history will be permanently removed. This cannot be undone."
          confirmLabel="Delete Outward"
          destructive
          onConfirm={() => deleteOutwardAction(outwardId)}
          onSuccess={() => router.push("/stock/outward")}
        />
      )}

      {/* Issued outwards can be cancelled too (stock goes back), but only by a Super Admin. */}
      {(status === "ISSUED" ? canCancelIssued : !isTerminal && canEdit) && (
        <RejectDialog
          trigger={
            <Button variant="outline" className="text-destructive hover:text-destructive">
              <Ban className="mr-2 h-4 w-4" /> Cancel Outward
            </Button>
          }
          title="Cancel this outward?"
          description={
            status === "ISSUED"
              ? "The entry stays, marked CANCELLED on the page and the print. Every item's quantity goes back into the warehouse today, and it drops out of the Outward Summary."
              : "The entry stays, marked CANCELLED on the page and the print. No stock has moved yet, so nothing else changes."
          }
          reasonRequired={false}
          reasonPlaceholder="e.g. Order called off by the hotel"
          confirmLabel="Cancel Outward"
          successMessage="Outward cancelled."
          onConfirm={(reason) => cancelOutwardAction(outwardId, reason)}
          onSuccess={refresh}
        />
      )}
    </div>
  );
}
