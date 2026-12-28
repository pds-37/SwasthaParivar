import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileTypeFromBuffer } from "file-type";

let running = 0;
export async function readDocument(buffer) {
  if (running >= 2) throw new Error("Document reader busy");
  running++;
  let worker, timer;
  try {
    worker = new Worker(new URL(import.meta.url), {
      workerData: buffer,
      resourceLimits: { maxOldGenerationSizeMb: 256 },
    });
    const text = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Document timed out")), 30000);
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", () => reject(new Error("Document reader stopped")));
    });
    if (!text || text.length < 3) throw new Error("No readable text");
    return {
      attachmentType: "text",
      confidence: "low",
      summary: "Local text preview · Verify against the original.\n" + text.slice(0, 1900) +
        (text.length > 1900 ? "…" : ""),
    };
  } finally {
    running--;
    clearTimeout(timer);
    await worker?.terminate();
  }
}

async function recognize(image) {
  const { createWorker } = await import("tesseract.js");
  const { default: english } = await import("@tesseract.js-data/eng");
  const ocr = await createWorker("eng", 1, { langPath: english.langPath, gzip: true, cacheMethod: "none" });
  try {
    const { data } = await ocr.recognize(image);
    return data.text.trim();
  } finally {
    await ocr.terminate();
  }
}

async function extract(buffer) {
  const type = await fileTypeFromBuffer(buffer);
  if (["image/jpeg", "image/png", "image/webp"].includes(type?.mime)) {
    const { loadImage, createCanvas } = await import("@napi-rs/canvas");
    const image = await loadImage(buffer);
    const scale = Math.min(1, 2000 / Math.max(image.width, image.height));
    const canvas = createCanvas(Math.ceil(image.width * scale), Math.ceil(image.height * scale));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return recognize(canvas.toBuffer("image/png"));
  }
  if (type?.mime !== "application/pdf") throw new Error("Unsupported file");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: true,
    maxImageSize: 16000000, verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let n = 1; n <= Math.min(pdf.numPages, 5); n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      const text = content.items.map(item => (item.str || "") + (item.hasEOL ? "\n" : " ")).join("").trim();
      if (text) pages.push(text);
      else if (n === 1) {
        const { createCanvas } = await import("@napi-rs/canvas");
        const size = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 1800 / Math.max(size.width, size.height) });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
        pages.push(await recognize(canvas.toBuffer("image/png")));
      }
      if (pages.join("\n").length > 1900) break;
    }
    return pages.join("\n").trim();
  } finally {
    await task.destroy();
  }
}

if (!isMainThread && workerData instanceof Uint8Array) {
  parentPort.postMessage(await extract(Buffer.from(workerData)));
}
