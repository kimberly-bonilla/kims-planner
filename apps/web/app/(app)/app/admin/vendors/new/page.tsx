import type { Metadata } from "next";
import Link from "next/link";
import { EMPTY_VENDOR_FORM } from "@kims-planner/core";
import { VendorForm } from "@/components/admin/vendor-form";
import { Card } from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth";
import { createVendor } from "../actions";

export const metadata: Metadata = { title: "Add a vendor" };

export default async function NewVendorPage() {
  await requireAdmin();
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <Link href="/app/admin/vendors" className="self-start text-sm font-medium text-plum underline underline-offset-4">
        <span aria-hidden="true">← </span>All vendors
      </Link>
      <h1 className="font-serif text-3xl text-plum md:text-4xl">Add a vendor</h1>
      <Card className="bg-ivory p-6 sm:p-8">
        <VendorForm mode="add" action={createVendor} initialValues={EMPTY_VENDOR_FORM} />
      </Card>
    </div>
  );
}
