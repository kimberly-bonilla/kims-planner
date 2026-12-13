"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  INQUIRY_MAX_ATTACHMENTS,
  INQUIRY_MAX_ATTACHMENT_BYTES,
  INQUIRY_PHOTO_MAX_DIMENSION,
  attachmentProblem,
  type AttachmentKind,
} from "@kims-planner/core";
import { confirmAttachment, prepareAttachmentUpload, removeAttachment } from "@/app/(app)/app/events/[eventId]/inquiries/actions";
import { FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import type { Attachment } from "@/lib/inquiries";
import { cn } from "@/lib/utils";

const UNREADABLE = "That image couldn't be opened. Choose a JPG, PNG or WebP (on a Mac, open HEIC photos in Preview and export them as JPEG).";

/**
 * Resize to fit INQUIRY_PHOTO_MAX_DIMENSION and re-save as JPEG. Phone photos
 * are often over 5 MB, and re-saving drops hidden details such as the GPS
 * location before anything is sent to vendors. Browsers that can read HEIC
 * (Safari) convert it here too.
 */
async function prepareImage(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(UNREADABLE);
  }
  const scale = Math.min(1, INQUIRY_PHOTO_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(UNREADABLE);
  // White behind transparent PNGs (JPEG has no transparency).
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.85, 0.7, 0.5]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= INQUIRY_MAX_ATTACHMENT_BYTES) return blob;
  }
  throw new Error("That image is too large. Please choose a smaller one.");
}

/**
 * Inspiration photos and colour palettes (OUT-3): pick or drop images, shown
 * as arch-shaped swatches. Files go straight to private storage through a
 * one-time link from the server.
 */
export function PhotoUploader({ eventId, inquiryId, attachments }: { eventId: string; inquiryId: string; attachments: Attachment[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [removing, startRemoving] = useTransition();
  const kindRef = useRef<AttachmentKind>("photo");
  const inputRef = useRef<HTMLInputElement>(null);
  const room = INQUIRY_MAX_ATTACHMENTS - attachments.length;

  async function upload(files: File[]) {
    setError(null);
    if (files.length === 0) return;
    if (files.length > room) {
      setError(room === 0 ? `You can add up to ${INQUIRY_MAX_ATTACHMENTS} photos to an inquiry.` : `You can add ${room} more ${room === 1 ? "photo" : "photos"}.`);
      files = files.slice(0, room);
      if (files.length === 0) return;
    }
    let added = 0;
    for (const [i, file] of files.entries()) {
      setBusy(files.length > 1 ? `Adding photo ${i + 1} of ${files.length}…` : "Adding photo…");
      try {
        const blob = await prepareImage(file);
        const problem = attachmentProblem({ type: blob.type, size: blob.size }, attachments.length + added);
        if (problem) throw new Error(problem);
        const ticket = await prepareAttachmentUpload(eventId, inquiryId, { type: blob.type, size: blob.size });
        if (!ticket.ok) throw new Error(ticket.message);
        const res = await fetch(ticket.signedUrl, { method: "PUT", headers: { "content-type": blob.type, "x-upsert": "false" }, body: blob });
        if (!res.ok) throw new Error("That photo couldn't be uploaded. Please try again.");
        const done = await confirmAttachment(eventId, inquiryId, ticket.path, kindRef.current);
        if (!done.ok) throw new Error(done.message);
        added++;
      } catch (e) {
        setError(e instanceof Error ? e.message : "That photo couldn't be added. Please try again.");
        break;
      }
    }
    setBusy(null);
    if (inputRef.current) inputRef.current.value = "";
    if (added > 0) router.refresh();
  }

  const choose = (kind: AttachmentKind) => {
    kindRef.current = kind;
    inputRef.current?.click();
  };

  const remove = (id: string) =>
    startRemoving(async () => {
      setError(null);
      const result = await removeAttachment(eventId, inquiryId, id);
      if (!result.ok) setError(result.message);
      else router.refresh();
    });

  return (
    <section aria-labelledby="photos-heading" className="flex flex-col gap-4 rounded-lg border border-rosy/40 bg-white p-5 shadow-sm" data-testid="photo-uploader">
      <div className="flex flex-col gap-1">
        <h2 id="photos-heading" className="font-serif text-xl text-plum">
          Inspiration photos
        </h2>
        <p className="text-sm text-cloak">
          Add up to {INQUIRY_MAX_ATTACHMENTS} photos or colour palettes. They&rsquo;re sent with your inquiry and stay private otherwise.
        </p>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          kindRef.current = "photo";
          void upload([...e.dataTransfer.files].filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name)));
        }}
        className={cn(
          "flex flex-col items-center gap-3 rounded-lg border-2 border-dashed border-rosy/60 bg-ivory px-4 py-6 text-center",
          dragging && "border-plum bg-chablis/40",
        )}
      >
        <p className="text-sm text-plum">Drop images here, or</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={() => choose("photo")} disabled={busy !== null || room <= 0}>
            Add photos
          </Button>
          <Button type="button" variant="outline" onClick={() => choose("palette")} disabled={busy !== null || room <= 0}>
            Add a colour palette
          </Button>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-label="Choose images"
          onChange={(e) => void upload([...(e.target.files ?? [])])}
        />
        <p className="text-xs text-cloak">JPG, PNG, WebP or iPhone photos. Large photos are made smaller for you.</p>
      </div>

      <p role="status" aria-live="polite" className="text-sm text-plum">
        {busy ?? (removing ? "Removing…" : "")}
      </p>
      {error && <FormMessage tone="error">{error}</FormMessage>}

      {attachments.length > 0 && (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5" aria-label="Added photos">
          {attachments.map((a, i) => (
            <li key={a.id} className="flex flex-col items-center gap-2">
              {/* Arch-shaped swatch, like the mood board reference. */}
              <div className="aspect-[3/4] w-full overflow-hidden rounded-t-full border border-rosy/50 bg-chablis">
                {a.url ? (
                  // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link from private storage
                  <img src={a.url} alt={`${a.kind === "palette" ? "Colour palette" : "Inspiration photo"} ${i + 1}`} className="size-full object-cover" />
                ) : (
                  <span className="flex size-full items-center justify-center p-2 text-xs text-plum">Preview unavailable</span>
                )}
              </div>
              <span className="text-xs text-plum">{a.kind === "palette" ? "Palette" : "Photo"}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-11"
                disabled={removing}
                onClick={() => remove(a.id)}
                aria-label={`Remove ${a.kind === "palette" ? "colour palette" : "inspiration photo"} ${i + 1}`}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
