/** Local document reading for the treatment workspace. Raw documents never leave the browser. */
import type { TreatmentSource } from "./treatment-agent-contract";

export const TREATMENT_DOCUMENT_ACCEPT = ".pdf,.html,.htm,.txt,.md,.markdown,.jpg,.jpeg,.png,.webp";
const DOCUMENT_MAX_BYTES = 100 * 1024 * 1024;
const TEXT_MAX_BYTES = 5 * 1024 * 1024;
const SOURCE_MAX_CHARS = 32_000;
const IMAGE_MAX_BYTES = 50 * 1024 * 1024;

type FileInfo = Pick<File, "name" | "size" | "type">;

export function classifyTreatmentFile(file: FileInfo): "pdf" | "html" | "text" {
  if (!file.size) throw new Error("This file is empty. Choose a file with your brief or paste your notes.");
  const ext = file.name.toLowerCase().split(".").at(-1);
  const kind = ext === "pdf" ? "pdf" : ext === "html" || ext === "htm" ? "html" :
    ["txt", "md", "markdown"].includes(ext ?? "") ? "text" : null;
  if (!kind) throw new Error("Use a PDF, HTML, text file or reference image. You can also paste text from your document.");
  const limit = kind === "text" ? TEXT_MAX_BYTES : DOCUMENT_MAX_BYTES;
  if (file.size > limit) throw new Error(`Choose a ${kind === "text" ? "text file under 5 MB" : "document under 100 MB"}, or paste the relevant sections.`);
  return kind;
}

export function limitTreatmentSourceText(value: string): { text: string; warnings: string[] } {
  const normalized = value.replace(/\r\n?/g, "\n").replace(/\0/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim();
  if (!normalized) throw new Error("No readable text was found. Add a text-based PDF or paste the brief and your notes.");
  const shortened = normalized.length > SOURCE_MAX_CHARS;
  return {
    text: normalized.slice(0, SOURCE_MAX_CHARS),
    warnings: shortened ? ["This source was shortened to its first 32,000 characters. Add any important later sections as notes."] : [],
  };
}

/** Template content is inert: image URLs, scripts and style sheets are never loaded or executed. */
export function treatmentHtmlText(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  template.content.querySelectorAll("script,style,noscript,template,svg,head,iframe,object,embed").forEach((node) => node.remove());
  template.content.querySelectorAll("br").forEach((node) => node.replaceWith("\n"));
  template.content.querySelectorAll("p,h1,h2,h3,h4,h5,h6,li,section,article,div,tr").forEach((node) => node.append("\n"));
  return template.content.textContent ?? "";
}

async function readPdfText(file: File, onProgress?: (message: string) => void) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder("ascii").decode(bytes.subarray(0, 1024)).includes("%PDF-")) {
    throw new Error("This file is not a readable PDF. Export it again or paste the brief.");
  }
  // Only load the parser when a PDF is actually added. Worker is bundled from the
  // same installed version and served by this app, with no third-party CDN.
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerPort) {
    pdfjs.GlobalWorkerOptions.workerPort = new Worker(
      new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url),
      { type: "module" },
    );
  }
  const task = pdfjs.getDocument({ data: bytes, disableFontFace: true });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 300) throw new Error("This PDF has more than 300 pages. Add the relevant pages or paste a shorter brief.");
    const pages: string[] = [];
    let chars = 0;
    let pagesRead = 0;
    for (let index = 1; index <= pdf.numPages; index++) {
      onProgress?.(`Reading page ${index} of ${pdf.numPages}`);
      const page = await pdf.getPage(index);
      const content = await page.getTextContent();
      const text = content.items.map((item) => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
      pages.push(text ? `[Page ${index}]\n${text}` : "");
      chars += text.length;
      pagesRead = index;
      page.cleanup();
      if (chars > SOURCE_MAX_CHARS) break;
    }
    const plain = pages.filter(Boolean).join("\n\n");
    if (!plain) throw new Error("This PDF has no readable text. It may contain scanned pages. Paste the brief and add reference images separately.");
    const result = limitTreatmentSourceText(plain);
    if (pagesRead < pdf.numPages && !result.warnings.length) {
      result.warnings.push(`Read the first ${pagesRead} of ${pdf.numPages} pages. Add any important later sections as notes.`);
    }
    const emptyPages = pages.filter((page) => !page).length;
    if (emptyPages) result.warnings.push(`${emptyPages} ${emptyPages === 1 ? "page has" : "pages have"} no readable text. Add notes for any information shown only in images.`);
    return result;
  } catch (error) {
    if (error instanceof Error && error.name === "PasswordException") {
      throw new Error("This PDF is password-protected. Add an unlocked copy or paste the brief.");
    }
    throw error;
  } finally {
    await task.destroy();
  }
}

export async function readTreatmentSource(file: File, onProgress?: (message: string) => void): Promise<TreatmentSource> {
  const kind = classifyTreatmentFile(file);
  onProgress?.("Reading your document");
  let result: { text: string; warnings: string[] };
  if (kind === "pdf") {
    result = await readPdfText(file, onProgress);
  } else {
    const raw = await file.text();
    if (raw.includes("\0") && (raw.match(/\0/g)?.length ?? 0) > raw.length * 0.05) {
      throw new Error("This looks like a binary file, not readable text. Export a PDF or paste your notes.");
    }
    result = limitTreatmentSourceText(kind === "html" ? treatmentHtmlText(raw) : raw);
    if (kind === "html") result.warnings.push("Read the document text. Add reference images separately; HTML layouts and embedded images are not imported.");
  }
  return { id: crypto.randomUUID(), name: file.name, ...result };
}

export function isTreatmentImage(file: FileInfo): boolean {
  return /\.(jpe?g|png|webp)$/i.test(file.name) || ["image/jpeg", "image/png", "image/webp"].includes(file.type);
}

/** Resize the working reference before upload; the original local image stays untouched. */
export async function prepareTreatmentImage(file: File): Promise<File> {
  if (!isTreatmentImage(file)) throw new Error("Choose a JPEG, PNG or WebP reference image.");
  if (!file.size || file.size > IMAGE_MAX_BYTES) throw new Error("Choose a reference image under 50 MB.");
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error("This image could not be read. Try exporting it as JPEG or PNG."); }
  try {
    if (bitmap.width * bitmap.height > 80_000_000) throw new Error("This image is too large to prepare. Export a smaller JPEG or PNG.");
    const ratio = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The image could not be prepared. Try another image.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const output = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.86));
    if (!output || output.size > 3 * 1024 * 1024) throw new Error("This image is still too large to upload. Export a smaller JPEG or PNG.");
    const ext = output.type === "image/png" ? "png" : output.type === "image/jpeg" ? "jpg" : "webp";
    return new File([output], file.name.replace(/\.[^.]+$/, "") + "." + ext, { type: output.type });
  } finally {
    bitmap.close();
  }
}
