import type { Metadata } from "next";
import Link from "next/link";
import { vendorToFormValues } from "@kims-planner/core";
import { EditVendor } from "@/components/admin/edit-vendor";
import { FormMessage } from "@/components/forms/field";
import { Card } from "@/components/ui/card";
import { getVendorForAdminOr404 } from "@/lib/admin-vendors";
import { requireAdmin } from "@/lib/auth";

type Props = {
  params: Promise<{ vendorId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requireAdmin();
  const vendor = await getVendorForAdminOr404((await params).vendorId);
  return { title: `Edit ${vendor.business_name}` };
}

export default async function EditVendorPage({ params, searchParams }: Props) {
  await requireAdmin();
  const [vendor, query] = await Promise.all([getVendorForAdminOr404((await params).vendorId), searchParams]);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <Link href="/app/admin/vendors" className="self-start text-sm font-medium text-plum underline underline-offset-4">
        <span aria-hidden="true">← </span>All vendors
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">{vendor.business_name}</h1>
        <p className="text-sm text-plum">
          {vendor.is_published ? (
            <>
              Published.{" "}
              <Link href={`/app/vendors/${vendor.id}`} className="font-medium underline underline-offset-4">
                View in the directory
              </Link>
            </>
          ) : (
            "Hidden from the directory."
          )}
        </p>
      </div>
      {query.created === "1" && (
        <FormMessage tone="success">
          {vendor.is_published ? "Vendor added. It's now in the directory." : "Vendor added as hidden."}
        </FormMessage>
      )}
      <Card className="bg-ivory p-6 sm:p-8">
        <EditVendor vendorId={vendor.id} name={vendor.business_name} initialValues={vendorToFormValues(vendor)} />
      </Card>
    </div>
  );
}
