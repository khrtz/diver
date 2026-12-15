import { fileSrcForItem } from "../../../../api";

/**
 * Copies the image referenced by `itemId` to the system clipboard as PNG.
 * Most clipboards (Win/Mac/Linux) accept PNG and JPEG only — anything else
 * (WebP, AVIF, GIF) gets transcoded via a canvas before write. Returns true
 * on success so the caller can show feedback.
 */
export async function copyImageToClipboard(itemId: number): Promise<boolean> {
  try {
    const url = await fileSrcForItem(itemId, "file");
    const res = await fetch(url);
    const blob = await res.blob();
    let outBlob = blob;
    const t = blob.type || "";
    // Re-encode anything outside the clipboard's accepted set into PNG.
    if (!t.startsWith("image/png") && !t.startsWith("image/jpeg")) {
      outBlob = await transcodeToPng(blob);
    }
    // Some platforms reject JPEG via clipboard.write — convert to PNG too.
    if (outBlob.type === "image/jpeg") {
      outBlob = await transcodeToPng(outBlob);
    }
    await navigator.clipboard.write([
      new ClipboardItem({ [outBlob.type]: outBlob }),
    ]);
    return true;
  } catch (e) {
    console.error("copyImageToClipboard failed", e);
    return false;
  }
}

async function transcodeToPng(blob: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas ctx");
  ctx.drawImage(bmp, 0, 0);
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("toBlob failed"))),
      "image/png",
    ),
  );
}
