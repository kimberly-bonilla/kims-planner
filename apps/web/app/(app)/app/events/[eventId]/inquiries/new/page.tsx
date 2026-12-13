import type { Metadata } from "next";
import Link from "next/link";
import { StepIndicator } from "@/components/inquiries/step-indicator";
import { VendorMultiSelect } from "@/components/inquiries/vendor-multi-select";
import { UpgradePrompt } from "@/components/premium/upgrade-prompt";
import { Button } from "@/components/ui/button";
import { getEventAccess } from "@/lib/event-access";
import { getEventOr404 } from "@/lib/events";
import { getContactableVendors } from "@/lib/inquiries";

export const metadata: Metadata = { title: "New inquiry" };

type Props = { params: Promise<{ eventId: string }>; searchParams: Promise<{ category?: string }> };

/** Choose which saved vendors to contact (OUT-1). */
export default async function NewInquiryPage({ params, searchParams }: Props) {
  const event = await getEventOr404((await params).eventId);
  const { category } = await searchParams;
  const [access, groups] = await Promise.all([getEventAccess(event.id), getContactableVendors(event.id)]);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <Link href={`/app/events/${event.id}/inquiries`} className="self-start text-sm text-plum underline underline-offset-4">
        Back to inquiries
      </Link>
      <div className="flex flex-col gap-3">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">New inquiry</h1>
        <StepIndicator current={0} />
        <p className="text-sm text-plum">Choose who to write to. One inquiry goes to vendors in one category, so they all get the questions that matter to them.</p>
      </div>

      {!access.premium ? (
        <UpgradePrompt
          title="Contact vendors in one go"
          description="With Premium, choose several saved vendors, add your details, questions and inspiration photos, and send one inquiry to all of them."
        />
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-rosy/40 bg-white p-6 shadow-sm">
          <p className="text-plum">Save some vendors first.</p>
          <p className="text-sm text-cloak">Tap the heart on vendors in the directory, then come back to contact them.</p>
          <Button asChild>
            <Link href="/app/vendors">Find vendors</Link>
          </Button>
        </div>
      ) : (
        <VendorMultiSelect eventId={event.id} groups={groups} initialCategory={category} />
      )}
    </div>
  );
}
