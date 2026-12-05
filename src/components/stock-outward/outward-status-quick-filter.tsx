"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";

/** One-click status filters for the steps bulk actions work on; same `status` URL param as the dropdown. */
const QUICK_FILTERS = [
  { value: null, label: "All" },
  { value: "DRAFT", label: "Drafts" },
  { value: "PENDING_APPROVAL", label: "Pending Approval" },
  { value: "APPROVED", label: "Approved" },
] as const;

export function OutwardStatusQuickFilter() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const current = searchParams.get("status");

  function apply(value: string | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set("status", value);
    else params.delete("status");
    params.set("page", "1");
    startTransition(() => router.push(`?${params.toString()}`));
  }

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Quick status filter">
      {QUICK_FILTERS.map((filter) => (
        <Button
          key={filter.label}
          size="sm"
          variant={current === filter.value ? "default" : "outline"}
          aria-pressed={current === filter.value}
          disabled={isPending}
          onClick={() => apply(filter.value)}
        >
          {filter.label}
        </Button>
      ))}
    </div>
  );
}
