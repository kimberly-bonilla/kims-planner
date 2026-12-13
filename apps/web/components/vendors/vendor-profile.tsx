import Link from "next/link";
import { midSentence, phoneHref, safeWebsiteUrl, vendorCategoryLabel, websiteLabel, type VendorStatus } from "@kims-planner/core";
import { LaceBorder } from "@/components/brand/lace-border";
import { Card } from "@/components/ui/card";
import type { VendorProfile } from "@/lib/vendors";
import { FavoriteButton } from "./favorite-button";
import { StatusBadge } from "./vendor-status";

/** A vendor's profile: business info, description and contact details (VND-2). */
export function VendorProfileView({
  vendor,
  backHref,
  isAdmin = false,
  eventId = null,
  status = null,
  emailHref,
  premium = false,
}: {
  vendor: VendorProfile;
  backHref: string;
  /** Admins see an Edit link, and a note when the profile is hidden. */
  isAdmin?: boolean;
  /** The event to save to; null before the user has one (no Save button). */
  eventId?: string | null;
  /** This vendor's status in the event, or null when not saved. */
  status?: VendorStatus | null;
  /** The email link: a message already written about the event (see vendorEmailHref). */
  emailHref?: string;
  /** Premium users are pointed to inquiries instead of the Premium pitch. */
  premium?: boolean;
}) {
  const website = safeWebsiteUrl(vendor.website);
  const hasContact = Boolean(vendor.contact_email || vendor.phone || website);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={backHref} className="text-sm font-medium text-plum underline underline-offset-4">
          <span aria-hidden="true">← </span>Back to vendors
        </Link>
        {isAdmin && (
          <Link href={`/app/admin/vendors/${vendor.id}`} className="text-sm font-medium text-plum underline underline-offset-4">
            Edit vendor
          </Link>
        )}
      </div>
      {isAdmin && !vendor.is_published && (
        <p className="rounded-md bg-chablis px-4 py-3 text-sm font-medium text-plum">
          This profile is hidden from the directory. Only admins can see this page.
        </p>
      )}

      <Card className="overflow-hidden bg-ivory">
        <LaceBorder />
        <div className="flex flex-col gap-6 px-6 py-8 md:px-10">
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-cloak">
              {vendorCategoryLabel(vendor.category, "singular")} · {vendor.city}
            </p>
            <h1 className="font-serif text-4xl text-plum md:text-5xl">{vendor.business_name}</h1>
          </div>

          {eventId && (
            <div className="flex flex-wrap items-center gap-3">
              <FavoriteButton
                eventId={eventId}
                vendorId={vendor.id}
                vendorName={vendor.business_name}
                status={status}
                variant="button"
              />
              {status && (
                <p className="flex flex-wrap items-center gap-2 text-sm text-plum">
                  <span>Status:</span>
                  <StatusBadge status={status} />
                  <Link href={`/app/events/${eventId}/vendors`} className="font-medium underline underline-offset-4">
                    Change it in My vendors
                  </Link>
                </p>
              )}
            </div>
          )}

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
                      <a href={emailHref ?? `mailto:${vendor.contact_email}`} className="text-plum underline underline-offset-4">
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
            {vendor.contact_email && eventId && (
              <p className="text-sm text-cloak" data-testid="email-hint">
                {premium ? (
                  <>
                    The email link opens your email app with a message ready to edit. To ask several{" "}
                    {midSentence(vendorCategoryLabel(vendor.category))} at once, with your photos,{" "}
                    <Link
                      href={`/app/events/${eventId}/inquiries/new?category=${vendor.category}`}
                      className="font-medium text-plum underline underline-offset-4"
                    >
                      start an inquiry
                    </Link>
                    .
                  </>
                ) : (
                  <>
                    The email link opens your email app with a message ready to edit and send. With Premium, we write
                    inquiries for you and send them to several vendors at once.{" "}
                    <Link href="/pricing" className="font-medium text-plum underline underline-offset-4">
                      See Premium
                    </Link>
                  </>
                )}
              </p>
            )}
          </section>
        </div>
        <LaceBorder flip />
      </Card>
    </div>
  );
}
