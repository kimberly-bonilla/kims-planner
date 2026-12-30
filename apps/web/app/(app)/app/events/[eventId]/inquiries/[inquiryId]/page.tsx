import type { Metadata } from "next";
import Link from "next/link";
import { inquiryStatusLabel, inquiryStep, midSentence, vendorCategoryLabel } from "@kims-planner/core";
import { DeleteInquiryButton } from "@/components/inquiries/delete-inquiry-button";
import { EmailDraftEditor } from "@/components/inquiries/email-draft-editor";
import { InquiryForm } from "@/components/inquiries/inquiry-form";
import { SendPanel } from "@/components/inquiries/send-panel";
import { PhotoUploader } from "@/components/inquiries/photo-uploader";
import { StepIndicator } from "@/components/inquiries/step-indicator";
import { UpgradePrompt } from "@/components/premium/upgrade-prompt";
import { openAiSettings } from "@/lib/ai/openai";
import { getEventAccess } from "@/lib/event-access";
import { getEventOr404 } from "@/lib/events";
import { getInquiryOr404 } from "@/lib/inquiries";
import { emailSettings } from "@/lib/inquiry-send";

export const metadata: Metadata = { title: "Inquiry" };
// Sending emails each vendor in turn (Slice 16); allow time for up to 20.
export const maxDuration = 60;

type Params = { params: Promise<{ eventId: string; inquiryId: string }> };

/**
 * The inquiry builder: details, notes, questions and photos (OUT-2, OUT-3),
 * then the email, written by AI, edited and approved (OUT-4, OUT-5).
 */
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
        <StepIndicator current={inquiryStep(inquiry.status, inquiry.draftEmail !== null)} />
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
      ) : inquiry.status !== "draft" && !inquiry.approvedEmail ? (
        <p className="rounded-md bg-white p-4 text-sm text-plum">This inquiry is {inquiryStatusLabel(inquiry.status).toLowerCase()} and can&rsquo;t be changed.</p>
      ) : null}

      {inquiry.status !== "draft" && inquiry.approvedEmail && (
        <section aria-labelledby="approved-heading" className="flex flex-col gap-4 rounded-lg border border-rosy/40 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-1">
            <h2 id="approved-heading" className="font-serif text-xl text-plum">
              {inquiry.status === "sent" ? "Your email" : "Your approved email"}
            </h2>
            <p data-testid="inquiry-status" className="text-sm text-cloak">
              {inquiryStatusLabel(inquiry.status)}.{" "}
              {inquiry.status === "approved"
                ? "Nothing has been sent yet."
                : inquiry.status === "sent"
                  ? "Replies from vendors will come to you."
                  : null}
            </p>
          </div>
          <div className="flex flex-col gap-3 rounded-md bg-ivory p-4 text-plum">
            <p>
              <span className="font-medium">Subject:</span> {inquiry.approvedEmail.subject}
            </p>
            <p className="whitespace-pre-wrap break-words">{inquiry.approvedEmail.body}</p>
          </div>
          {access.premium && (
            <SendPanel
              eventId={event.id}
              inquiryId={inquiry.id}
              status={inquiry.status}
              vendors={inquiry.vendors}
              sendingAvailable={emailSettings() !== null}
            />
          )}
        </section>
      )}

      {editable && (
        <>
          <InquiryForm eventId={event.id} inquiryId={inquiry.id} details={inquiry.details} notes={inquiry.notes} questions={inquiry.questions} />
          <PhotoUploader eventId={event.id} inquiryId={inquiry.id} attachments={inquiry.attachments} />
          <EmailDraftEditor
            eventId={event.id}
            inquiryId={inquiry.id}
            draft={inquiry.draftEmail}
            vendorNames={inquiry.vendors.map((v) => v.name)}
            aiAvailable={openAiSettings() !== null}
          />
        </>
      )}
      {access.premium && (
        <div className="flex justify-end">
          <DeleteInquiryButton eventId={event.id} inquiryId={inquiry.id} status={inquiry.status} />
        </div>
      )}
    </div>
  );
}
