import type { Metadata } from "next";
import Link from "next/link";
import { inquiryStatusLabel, midSentence, vendorCategoryLabel } from "@kims-planner/core";
import { DeleteInquiryButton } from "@/components/inquiries/delete-inquiry-button";
import { InquiryForm } from "@/components/inquiries/inquiry-form";
import { PhotoUploader } from "@/components/inquiries/photo-uploader";
import { StepIndicator } from "@/components/inquiries/step-indicator";
import { UpgradePrompt } from "@/components/premium/upgrade-prompt";
import { getEventAccess } from "@/lib/event-access";
import { getEventOr404 } from "@/lib/events";
import { getInquiryOr404 } from "@/lib/inquiries";

export const metadata: Metadata = { title: "Inquiry" };

type Params = { params: Promise<{ eventId: string; inquiryId: string }> };

/** The inquiry builder, step 1: details, notes, questions and photos (OUT-2, OUT-3). */
export default async function InquiryPage({ params }: Params) {
  const { eventId, inquiryId } = await params;
  const event = await getEventOr404(eventId);
  const [access, inquiry] = await Promise.all([getEventAccess(event.id), getInquiryOr404(event.id, inquiryId)]);
  const category = vendorCategoryLabel(inquiry.category);
  const editable = access.premium && inquiry.status === "draft";

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <Link href={`/app/events/${event.id}/inquiries`} className="self-start text-sm text-plum underline underline-offset-4">
        Back to inquiries
      </Link>
      <div className="flex flex-col gap-3">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">Inquiry to {midSentence(category)}</h1>
        <StepIndicator current={0} />
      </div>

      <section aria-labelledby="recipients-heading" className="flex flex-col gap-2 rounded-lg border border-rosy/40 bg-white p-5 shadow-sm">
        <h2 id="recipients-heading" className="font-serif text-xl text-plum">
          Going to {inquiry.vendors.length} {inquiry.vendors.length === 1 ? "vendor" : "vendors"}
        </h2>
        <p className="text-sm text-cloak">Each vendor gets their own email, so they won&rsquo;t see who else you contacted.</p>
        <ul className="flex flex-wrap gap-2" aria-label="Vendors">
          {inquiry.vendors.map((v) => (
            <li key={v.id} className="rounded-full bg-chablis px-3 py-1 text-sm text-plum">
              {v.name} <span className="sr-only">in </span>
              <span aria-hidden="true">· </span>
              {v.city}
            </li>
          ))}
        </ul>
      </section>

      {!access.premium ? (
        <UpgradePrompt title="Get Premium again to finish this inquiry" description="Your draft and photos are saved. With Premium you can edit it and send it to these vendors." />
      ) : inquiry.status !== "draft" ? (
        <p className="rounded-md bg-white p-4 text-sm text-plum">This inquiry is {inquiryStatusLabel(inquiry.status).toLowerCase()} and can&rsquo;t be changed.</p>
      ) : null}

      {editable && (
        <>
          <InquiryForm eventId={event.id} inquiryId={inquiry.id} details={inquiry.details} notes={inquiry.notes} questions={inquiry.questions} />
          <PhotoUploader eventId={event.id} inquiryId={inquiry.id} attachments={inquiry.attachments} />
          <div className="flex flex-col gap-3 rounded-lg border border-rosy/40 bg-ivory p-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-plum">Next, we&rsquo;ll write the email for you to review. Coming soon: your draft is saved until then.</p>
            <DeleteInquiryButton eventId={event.id} inquiryId={inquiry.id} />
          </div>
        </>
      )}
    </div>
  );
}
