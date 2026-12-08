import type { Metadata } from "next";
import Link from "next/link";
import { AdminVendorTable } from "@/components/admin/admin-vendor-table";
import { FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { getAllVendorsForAdmin } from "@/lib/admin-vendors";
import { requireAdmin } from "@/lib/auth";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export const metadata: Metadata = { title: "Vendor admin" };

/** Admin list of every vendor profile, published or hidden (VND-4). */
export default async function AdminVendorsPage({ searchParams }: Props) {
  await requireAdmin();
  const [vendors, params] = await Promise.all([getAllVendorsForAdmin(), searchParams]);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-serif text-3xl text-plum md:text-4xl">Vendor admin</h1>
          {/* Plum, not cloak: this sits on the pink app background. */}
          <p className="text-sm text-plum">Add, edit, publish or hide vendor profiles in the directory.</p>
        </div>
        <Button asChild>
          <Link href="/app/admin/vendors/new">Add vendor</Link>
        </Button>
      </div>
      {params.deleted === "1" && <FormMessage tone="success">The vendor was deleted.</FormMessage>}
      <AdminVendorTable vendors={vendors} />
    </div>
  );
}
