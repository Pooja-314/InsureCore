"use client";
import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { Card, PageHeader, StatusBadge } from "@/components/ui";
import { date, money } from "@/lib/format";

type P = { id: string; number: string; status: string; premium: string; sumInsured: string; effectiveDate: string; expiryDate: string; product: { name: string }; customer: { fullName: string } };

export default function PoliciesPage() {
  return (
    <>
      <PageHeader title="Policies" subtitle="Issued policies within your access scope" />
      <Card>
        <DataTable<P> queryKey="policies" endpoint="/policies" statuses={["ACTIVE", "EXPIRED", "CANCELLED"]} searchPlaceholder="Search policy number" columns={[
          { header: "Policy", cell: (p) => <Link className="font-medium text-brand-600 hover:underline" href={`/policies/${p.id}`}>{p.number}</Link> },
          { header: "Holder", cell: (p) => p.customer.fullName }, { header: "Product", cell: (p) => p.product.name },
          { header: "Sum insured", cell: (p) => money(p.sumInsured), className: "text-right tabular-nums" },
          { header: "Premium", cell: (p) => money(p.premium), className: "text-right tabular-nums" },
          { header: "Period", cell: (p) => `${date(p.effectiveDate)} – ${date(p.expiryDate)}` }, { header: "Status", cell: (p) => <StatusBadge status={p.status} /> },
        ]} />
      </Card>
    </>
  );
}
