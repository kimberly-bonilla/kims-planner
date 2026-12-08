"use client";

import { useState } from "react";
import type { VendorFormValues } from "@kims-planner/core";
import { deleteVendor, updateVendor } from "@/app/(app)/app/admin/vendors/actions";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import { VendorForm } from "./vendor-form";

/** Edit form plus the delete confirmation for one vendor. */
export function EditVendor({ vendorId, name, initialValues }: { vendorId: string; name: string; initialValues: VendorFormValues }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <VendorForm
        mode="edit"
        action={updateVendor.bind(null, vendorId)}
        initialValues={initialValues}
        onDelete={() => setConfirming(true)}
      />
      <ConfirmDeleteDialog
        open={confirming}
        title={`Delete ${name}?`}
        description="This removes the profile for good and can't be undone. To take it out of the directory but keep it, untick Published instead."
        confirmLabel="Delete vendor"
        // On success the action redirects to the vendor list.
        onConfirm={() => deleteVendor(vendorId)}
        onClose={() => setConfirming(false)}
      />
    </>
  );
}
