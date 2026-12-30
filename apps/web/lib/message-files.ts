import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { MESSAGE_BUCKET } from "@/lib/vendor-replies";

/**
 * Removes vendors' files after their messages were deleted, from the rows
 * delete_conversation / delete_inquiry returned. Users can't write to this
 * bucket, so the server does it. The messages are already gone, so a failure
 * is logged rather than shown: nothing links to the files any more.
 */
export async function removeMessageFiles(rows: unknown): Promise<void> {
  const paths = ((rows as { storage_path: string }[] | null) ?? []).map((r) => r.storage_path);
  if (paths.length === 0) return;
  const admin = createAdminClient();
  const error = admin ? (await admin.storage.from(MESSAGE_BUCKET).remove(paths)).error : new Error("no service role key");
  if (error) console.error(`Removing ${paths.length} deleted message files failed:`, error.message);
}
