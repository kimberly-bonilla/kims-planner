import Link from "next/link";
import { phoneHref, safeWebsiteUrl, vendorCategoryLabel, websiteLabel } from "@kims-planner/core";
import { LaceBorder } from "@/components/brand/lace-border";
import { Card } from "@/components/ui/card";
import type { VendorProfile } from "@/lib/vendors";

/** A vendor's profile: business info, description and contact details (VND-2). */
export function VendorProfileView({ vendor, backHref }: { vendor: VendorProfile; backHref: string }) {
  const website = safeWebsiteUrl(vendor.website);
  const hasContact = Boolean(vendor.contact_email || vendor.phone || website);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <Link href={backHref} className="self-start text-sm font-medium text-plum underline underline-offset-4">
        <span aria-hidden="true">← </span>Back to vendors
      </Link>

      <Card className="overflow-hidden bg-ivory">
        <LaceBorder />
        <div className="flex flex-col gap-6 px-6 py-8 md:px-10">
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-cloak">
              {vendorCategoryLabel(vendor.category, "singular")} · {vendor.city}
            </p>
            <h1 className="font-serif text-4xl text-plum md:text-5xl">{vendor.business_name}</h1>
          </div>

          {vendor.description && <p className="whitespace-pre-line text-base text-plum">{vendor.description}</p>}

          <section aria-labelledby="vendor-contact-heading" className="flex flex-col gap-3">
            <h2 id="vendor-contact-heading" className="font-serif text-2xl text-plum">
              Contact
            </h2>
            {hasContact ? (
              <dl className="grid gap-3 sm:grid-cols-[8rem_1fr]">
                {vendor.contact_email && (
                  <>
                    <dt className="text-sm text-cloak">Email</dt>
                    <dd className="min-w-0 break-words">
                      <a href={`mailto:${vendor.contact_email}`} className="text-plum underline underline-offset-4">
                        {vendor.contact_email}
                      </a>
                    </dd>
                  </>
                )}
                {vendor.phone && (
                  <>
                    <dt className="text-sm text-cloak">Phone</dt>
                    <dd className="tabular-nums lining-nums">
                      <a href={phoneHref(vendor.phone)} className="text-plum underline underline-offset-4">
                        {vendor.phone}
                      </a>
                    </dd>
                  </>
                )}
                {website && (
                  <>
                    <dt className="text-sm text-cloak">Website</dt>
                    <dd className="min-w-0 break-words">
                      <a
                        href={website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-plum underline underline-offset-4"
                      >
                        {websiteLabel(website)}
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    </dd>
                  </>
                )}
              </dl>
            ) : (
              <p className="text-sm text-cloak">No contact details yet.</p>
            )}
          </section>
        </div>
        <LaceBorder flip />
      </Card>
    </div>
  );
}
