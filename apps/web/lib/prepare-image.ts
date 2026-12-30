import { INQUIRY_MAX_ATTACHMENT_BYTES, INQUIRY_PHOTO_MAX_DIMENSION } from "@kims-planner/core";

const UNREADABLE = "That image couldn't be opened. Choose a JPG, PNG or WebP (on a Mac, open HEIC photos in Preview and export them as JPEG).";

/**
 * Resize to fit INQUIRY_PHOTO_MAX_DIMENSION and re-save as JPEG. Phone photos
 * are often over 5 MB, and re-saving drops hidden details such as the GPS
 * location before anything is sent to vendors. Browsers that can read HEIC
 * (Safari) convert it here too.
 */
export async function prepareImage(file: File): Promise<Blob> {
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
