"use client";

import { useEffect, useRef, useState } from "react";
import { EMAIL_BODY_MAX_LENGTH, REPLY_MAX_PHOTOS, hubReplyMessage, hubReplySchema, replyPhotosProblem } from "@kims-planner/core";
import { draftHubReply, prepareReplyPhotos, sendHubReply } from "@/app/(app)/app/events/[eventId]/hub/reply-actions";
import { FormMessage, TextareaField } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { prepareImage } from "@/lib/prepare-image";

type Photo = { id: string; blob: Blob; url: string };
type Busy = "sending" | "writing" | "photos" | null;

/**
 * Reply to a vendor from the hub. Photos stay in the browser until Send, so
 * nothing is stored for a reply that's never sent.
 */
export function ReplyComposer({
  eventId,
  conversationId,
  vendorName,
  replyTo,
  aiAvailable,
}: {
  eventId: string;
  conversationId: string;
  vendorName: string;
  replyTo: string;
  aiAvailable: boolean;
}) {
  const [body, setBody] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // What the box said before AI replaced it, for Undo.
  const [beforeAi, setBeforeAi] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // One id per reply: sending it twice (double click, lost answer) sends one email.
  const replyId = useRef<string | null>(null);
  const working = useRef(false);

  // Free the previews when leaving the conversation.
  const photosRef = useRef(photos);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  /** Runs one thing at a time, and turns a lost connection into a message. */
  async function run(kind: Exclude<Busy, null>, task: () => Promise<void>, offline: string) {
    if (working.current) return;
    working.current = true;
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      await task();
    } catch {
      setError(offline);
    } finally {
      working.current = false;
      setBusy(null);
    }
  }

  const reset = () => {
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos([]);
    setBody("");
    setBeforeAi(null);
    replyId.current = null;
  };

  const send = () =>
    run(
      "sending",
      async () => {
        const checked = hubReplySchema.safeParse(body);
        if (!checked.success) return setError(checked.error.issues[0]?.message ?? "Write a message first.");
        const id = (replyId.current ??= crypto.randomUUID());
        if (photos.length > 0) {
          const ticket = await prepareReplyPhotos(eventId, conversationId, id, photos.map((p) => p.blob.size));
          if (!ticket.ok) return setError(ticket.message);
          const uploads = await Promise.all(
            photos.map((p, i) => fetch(ticket.urls[i]!, { method: "PUT", headers: { "content-type": "image/jpeg", "x-upsert": "true" }, body: p.blob })),
          );
          if (uploads.some((r) => !r.ok)) return setError("The photos couldn't be uploaded. Please try again.");
        }
        const result = await sendHubReply(eventId, conversationId, id, checked.data, photos.length);
        if (result.ok) {
          reset();
          setNotice(`Your reply was sent to ${vendorName}.`);
          return;
        }
        // Saved in the conversation with Retry, so the box is done with it.
        if (result.saved) reset();
        if (result.newReply) replyId.current = null;
        setError(result.message);
      },
      "We couldn't tell if your reply was sent. Check your connection and press Send again: it won't be sent twice.",
    );

  const write = () =>
    run(
      "writing",
      async () => {
        const result = await draftHubReply(eventId, conversationId, body);
        if (!result.ok) return setError(result.message);
        setBeforeAi(body);
        setBody(result.body);
        setNotice("Here's a suggested reply. Check it and change anything before you send it.");
      },
      hubReplyMessage("ai_failed"),
    );

  const addPhotos = (files: File[]) =>
    run(
      "photos",
      async () => {
        const added: Photo[] = [];
        let problem: string | null = null;
        for (const file of files) {
          try {
            const blob = await prepareImage(file);
            problem = replyPhotosProblem([...photos, ...added].map((p) => p.blob.size).concat(blob.size));
            if (problem) break;
            added.push({ id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob) });
          } catch (e) {
            problem = (e as Error).message;
            break;
          }
        }
        if (added.length > 0) setPhotos([...photos, ...added]);
        if (problem) setError(problem);
        if (fileRef.current) fileRef.current.value = "";
      },
      "Those photos couldn't be added. Please try again.",
    );

  const removePhoto = (photo: Photo) => {
    URL.revokeObjectURL(photo.url);
    setPhotos(photos.filter((p) => p.id !== photo.id));
  };

  return (
    <form
      aria-label={`Reply to ${vendorName}`}
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="flex flex-col gap-3 border-t border-rosy/30 p-4 sm:p-6"
    >
      <TextareaField
        label={`Reply to ${vendorName}`}
        hint={`Goes to ${replyTo}. Their answer will show here.`}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={EMAIL_BODY_MAX_LENGTH}
        readOnly={busy === "sending" || busy === "writing"}
        rows={5}
        className="break-words"
      />

      {photos.length > 0 && (
        <ul className="flex flex-wrap gap-3" aria-label="Photos to send">
          {photos.map((p, i) => (
            <li key={p.id} className="flex flex-col items-center gap-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local preview, not a remote image */}
              <img src={p.url} alt={`Photo ${i + 1}`} className="size-20 rounded-md border border-rosy/50 object-cover" />
              <Button type="button" variant="ghost" size="sm" className="h-11" disabled={busy !== null} onClick={() => removePhoto(p)} aria-label={`Remove photo ${i + 1}`}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button type="submit" disabled={busy !== null}>
          {busy === "sending" ? "Sending…" : "Send reply"}
        </Button>
        <Button type="button" variant="outline" disabled={busy !== null || photos.length >= REPLY_MAX_PHOTOS} onClick={() => fileRef.current?.click()}>
          {busy === "photos" ? "Adding…" : "Add photos"}
        </Button>
        {aiAvailable && (
          <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void write()}>
            {busy === "writing" ? "Writing…" : "Help me write this"}
          </Button>
        )}
        {beforeAi !== null && (
          <Button
            type="button"
            variant="ghost"
            disabled={busy !== null}
            onClick={() => {
              setBody(beforeAi);
              setBeforeAi(null);
              setNotice(null);
            }}
          >
            Undo
          </Button>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose photos for your reply"
        onChange={(e) => void addPhotos([...(e.target.files ?? [])])}
      />
      {aiAvailable && (
        <p className="text-xs text-plum">
          Type a few words about what you want to say, or nothing, then choose Help me write this. It uses this conversation, and nothing is sent until you press Send.
        </p>
      )}

      {error && <FormMessage tone="error">{error}</FormMessage>}
      {notice && <FormMessage tone="success">{notice}</FormMessage>}
    </form>
  );
}
