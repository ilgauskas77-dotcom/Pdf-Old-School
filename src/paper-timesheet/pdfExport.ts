import {
  PDFDocument,
  type PDFFont,
  concatTransformationMatrix,
  degrees,
  popGraphicsState,
  pushGraphicsState,
  rgb,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PAPER_DAYS, computePaperAppTotals } from './storage';
import type { PaperPdfLayout, PaperSheetData, RenderedPaperPdfPage } from './types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

interface CachedAssets {
  pdfBytes: Uint8Array;
  regularFontBytes: Uint8Array;
  boldFontBytes: Uint8Array;
  layout: PaperPdfLayout;
}

let assetsPromise: Promise<CachedAssets> | null = null;
let blankImagePromise: Promise<string> | null = null;
let cachedSignatureSrc = '';
let cachedSignatureCropped = '';

export function warmPaperPdfAssets(): void {
  void getAssets().catch(() => {
    // ignore background warm-up failures
  });
}

async function getAssets(): Promise<CachedAssets> {
  if (!assetsPromise) {
    assetsPromise = (async () => {
      const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
      const paths = [
        `${base}assets/SPV-Blank-Timesheet.pdf`,
        `${base}assets/font-regular.otf`,
        `${base}assets/font-bold.otf`,
        `${base}assets/layout.json`,
      ];
      const buffers = await Promise.all(
        paths.map(async (p) => {
          const res = await fetch(p);
          if (!res.ok) throw Error(`Missing template asset: ${p}`);
          return new Uint8Array(await res.arrayBuffer());
        })
      );
      const layout = JSON.parse(new TextDecoder().decode(buffers[3])) as PaperPdfLayout;
      return {
        pdfBytes: buffers[0],
        regularFontBytes: buffers[1],
        boldFontBytes: buffers[2],
        layout,
      };
    })().catch((err) => {
      assetsPromise = null;
      throw err;
    });
  }
  return assetsPromise;
}

function cleanPdfText(text: unknown): string {
  return String(text ?? '')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-');
}

async function cropSignatureMargin(signatureDataUrl: string): Promise<string> {
  if (cachedSignatureSrc === signatureDataUrl && cachedSignatureCropped) {
    return cachedSignatureCropped;
  }
  let png = signatureDataUrl;
  try {
    const img = new Image();
    img.src = signatureDataUrl;
    await img.decode();
    const scan = document.createElement('canvas');
    scan.width = img.naturalWidth;
    scan.height = img.naturalHeight;
    const cx = scan.getContext('2d', { willReadFrequently: true });
    if (!cx) return png;
    cx.drawImage(img, 0, 0);
    const pixels = cx.getImageData(0, 0, scan.width, scan.height).data;
    let l = scan.width;
    let r = 0;
    let t = scan.height;
    let b = 0;
    for (let y = 0; y < scan.height; y++) {
      const rowOffset = y * scan.width * 4;
      for (let x = 0; x < scan.width; x++) {
        if (pixels[rowOffset + x * 4 + 3] > 45) {
          if (x < l) l = x;
          if (x > r) r = x;
          if (y < t) t = y;
          if (y > b) b = y;
        }
      }
    }
    if (r >= l && b >= t) {
      const margin = 8;
      l = Math.max(0, l - margin);
      t = Math.max(0, t - margin);
      r = Math.min(scan.width - 1, r + margin);
      b = Math.min(scan.height - 1, b + margin);
      const out = document.createElement('canvas');
      out.width = r - l + 1;
      out.height = b - t + 1;
      out.getContext('2d')?.drawImage(scan, l, t, out.width, out.height, 0, 0, out.width, out.height);
      png = out.toDataURL('image/png');
    }
  } catch {
    // Use raw signature data URL if cropping fails
  }
  cachedSignatureSrc = signatureDataUrl;
  cachedSignatureCropped = png;
  return png;
}

export async function renderBlankPaperTemplateImage(): Promise<string> {
  if (!blankImagePromise) {
    blankImagePromise = (async () => {
      const assets = await getAssets();
      const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(assets.pdfBytes) });
      const doc = await loadingTask.promise;
      try {
        const page = await doc.getPage(1);
        const viewport = page.getViewport({ scale: 2.5 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw Error('Canvas unavailable');
        await page.render({ canvas, canvasContext: context, viewport }).promise;
        page.cleanup();
        return canvas.toDataURL('image/webp', 0.94);
      } finally {
        await loadingTask.destroy();
      }
    })().catch((err) => {
      blankImagePromise = null;
      throw err;
    });
  }
  return blankImagePromise;
}

export function buildPaperPdfFilename(sheet: PaperSheetData): string {
  const employee =
    (sheet.employee || 'Worker')
      .trim()
      .replace(/[^a-z0-9_-]+/gi, '_')
      .replace(/^_+|_+$/g, '') || 'Worker';
  const wc = (sheet.weekCommencing || 'Paper')
    .trim()
    .replace(/[^a-z0-9_-]+/gi, '_')
    .replace(/^_+|_+$/g, '');
  return `SPV_Timesheet_${employee}${wc ? `_${wc}` : ''}.pdf`;
}

export async function createPaperSheetPdf(sheet: PaperSheetData): Promise<{
  blob: Blob;
  filename: string;
}> {
  const assets = await getAssets();
  const pdf = await PDFDocument.load(assets.pdfBytes);
  pdf.registerFontkit(fontkit);
  const regular = await pdf.embedFont(assets.regularFontBytes, { subset: false });
  const bold = await pdf.embedFont(assets.boldFontBytes, { subset: false });
  const layout = assets.layout;

  const page = pdf.getPage(0);
  const ink = sheet.inkColor === 'blue' ? rgb(0.09, 0.23, 0.56) : rgb(0.08, 0.09, 0.12);

  const wrap = (value: string, font: PDFFont, size: number, width: number): string[] => {
    const lines: string[] = [];
    for (const paragraph of cleanPdfText(value).split('\n')) {
      let line = '';
      for (let word of paragraph.trim().split(/\s+/)) {
        if (!word) continue;
        while (font.widthOfTextAtSize(word, size) > width) {
          let cut = word.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > width) cut--;
          if (line) {
            lines.push(line);
            line = '';
          }
          lines.push(word.slice(0, cut));
          word = word.slice(cut);
        }
        const merged = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(merged, size) > width && line) {
          lines.push(line);
          line = word;
        } else {
          line = merged;
        }
      }
      lines.push(line);
    }
    return lines;
  };

  const put = (
    value: string,
    x: number,
    y: number,
    width: number,
    height: number,
    preferred = 9.5,
    font: PDFFont = regular,
    field = 'field'
  ) => {
    const text = cleanPdfText(value);
    if (!text.trim()) return;
    let size = preferred;
    let lines: string[] = [];
    while (size >= 4.5) {
      lines = wrap(text, font, size, width);
      if (lines.length * size * 1.2 <= height) break;
      size -= 0.5;
    }
    if (size < 4.5) {
      throw Error(`${field} has too much text for the SPV sheet. Shorten the entry slightly.`);
    }
    for (const [i, line] of lines.entries()) {
      page.drawText(line, { x, y: y - i * size * 1.2, size, font, color: ink });
    }
  };

  // Use raw coordinate transform aligned to official PDF layout
  page.drawText('', { x: 0, y: 0, size: 1, font: regular });
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, 1, 0, -22));

  put(sheet.employee, 124, 795, 194, 14, 10, regular, 'Employee');
  put(sheet.weekCommencing, 365, 795, 181, 14, 10, regular, 'Week commencing');
  put(sheet.foreman, 123, 773, 176, 14, 10, regular, 'Foreman');

  if (
    typeof sheet.signature === 'string' &&
    /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(sheet.signature)
  ) {
    const png = await cropSignatureMargin(sheet.signature);
    const sign = await pdf.embedPng(png);
    const ratio = Math.min(150 / sign.width, 23 / sign.height);
    page.drawImage(sign, { x: 388, y: 765, width: sign.width * ratio, height: sign.height * ratio });
  }

  for (let i = 0; i < 7; i++) {
    const row = sheet.days[i];
    if (!row) continue;
    const top = layout.rowTop - i * layout.rowHeight;
    const values = [
      row.start,
      row.finish,
      row.lodge,
      row.hours,
      row.location,
      row.amWork,
      row.pmWork,
    ];
    for (let j = 0; j < values.length; j++) {
      const pad = j === 4 ? 2 : 4;
      const x = layout.columns[j + 1] + pad;
      const width = layout.columns[j + 2] - x - pad;
      const fieldName = `${PAPER_DAYS[i]} ${
        ['start', 'finish', 'lodge', 'hours', 'location', 'before break', 'after break'][j]
      }`;
      put(values[j] || '', x, top - 14, width, layout.rowHeight - 16, 8.5, regular, fieldName);
    }
  }

  const drawRowWatermark = (label: string, centerX: number, centerY: number, fontSize: number) => {
    const angleDeg = -4;
    const rad = (angleDeg * Math.PI) / 180;
    const tw = bold.widthOfTextAtSize(label, fontSize);
    const th = fontSize * 0.72;
    const x = centerX - (tw / 2) * Math.cos(rad) + (th / 2) * Math.sin(rad);
    const y = centerY - (tw / 2) * Math.sin(rad) - (th / 2) * Math.cos(rad);
    page.drawText(label, {
      x,
      y,
      size: fontSize,
      font: bold,
      color: rgb(0.32, 0.37, 0.45),
      opacity: 0.26,
      rotate: degrees(angleDeg),
    });
  };

  const bothWeekendOff = Boolean(sheet.days[5]?.offLabel && sheet.days[6]?.offLabel);
  const wmCenterX = (layout.columns[1] + layout.columns[8]) / 2;
  for (let i = 0; i < 7; i++) {
    const row = sheet.days[i];
    if (!row?.offLabel) continue;
    if (bothWeekendOff && i === 6) continue;
    if (bothWeekendOff && i === 5) {
      const topSat = layout.rowTop - 5 * layout.rowHeight;
      const bottomSun = layout.rowTop - 7 * layout.rowHeight;
      drawRowWatermark('W E E K E N D   O F F', wmCenterX, (topSat + bottomSun) / 2, 26);
      continue;
    }
    const rowTop = layout.rowTop - i * layout.rowHeight;
    const labelText = row.offLabel === 'WEEKEND OFF' ? 'W E E K E N D   O F F' : 'D A Y   O F F';
    drawRowWatermark(labelText, wmCenterX, rowTop - layout.rowHeight / 2, 20);
  }

  const { autoLodge, autoHours } = computePaperAppTotals(sheet);
  const totalLodge = sheet.totalLodge.trim() || autoLodge;
  const totalHours = sheet.totalHours.trim() || autoHours;
  if (totalLodge) put(totalLodge, 158, layout.totalsY, 34, 12, 8.5, bold, 'Total lodge');
  if (totalHours) put(totalHours, 194, layout.totalsY, 34, 12, 8.5, bold, 'Total hours');

  page.pushOperators(popGraphicsState());
  pdf.setTitle(`SPV Paper Timesheet - ${cleanPdfText(sheet.employee || 'Worker')}`);
  pdf.setAuthor('SPV Paper Timesheet');

  const bytes = await pdf.save();
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);

  return {
    blob: new Blob([ab], { type: 'application/pdf' }),
    filename: buildPaperPdfFilename(sheet),
  };
}

export async function renderPdfBlobToPages(blob: Blob): Promise<RenderedPaperPdfPage[]> {
  const bytes = await blob.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
  const doc = await loadingTask.promise;
  const pixelRatio = Math.min(window.devicePixelRatio || 1.5, 2.25);
  const pages: RenderedPaperPdfPage[] = [];

  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetWidth = Math.min(760, Math.max(320, window.innerWidth - 48));
      const scale = targetWidth / baseViewport.width;
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width * pixelRatio);
      canvas.height = Math.ceil(viewport.height * pixelRatio);
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) continue;

      await page.render({
        canvas,
        canvasContext: context,
        viewport,
        transform: [pixelRatio, 0, 0, pixelRatio, 0, 0],
      }).promise;

      pages.push({
        dataUrl: canvas.toDataURL('image/webp', 0.92),
        width: viewport.width,
        height: viewport.height,
      });
      page.cleanup();
    }
  } finally {
    await loadingTask.destroy();
  }

  return pages;
}

export function downloadPaperPdf(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 25000);
}

export async function sharePaperPdfOnDevice(
  blob: Blob,
  filename: string,
  sheet: PaperSheetData
): Promise<'shared' | 'cancelled' | 'downloaded'> {
  const file = new File([blob], filename, { type: 'application/pdf' });
  const worker = sheet.employee.trim() || 'Worker';
  const summaryLines = [`SPV Timesheet — ${worker}`];
  if (sheet.weekCommencing.trim()) summaryLines.push(`W/C ${sheet.weekCommencing.trim()}`);
  const totals = computePaperAppTotals(sheet);
  if (totals.autoHours) summaryLines.push(`Total hours: ${sheet.totalHours.trim() || totals.autoHours}`);
  const text = summaryLines.join('\n');

  if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({
        files: [file],
        title: filename,
        text,
      });
      return 'shared';
    } catch (err) {
      if ((err as Error).name === 'AbortError') return 'cancelled';
    }
  }

  downloadPaperPdf(blob, filename);
  return 'downloaded';
}

export function printPaperPdf(blob: Blob): Promise<boolean> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '1px';
    iframe.style.height = '1px';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    iframe.setAttribute('aria-hidden', 'true');
    iframe.src = url;

    const cleanup = () => {
      window.setTimeout(() => {
        iframe.remove();
        URL.revokeObjectURL(url);
      }, 60000);
    };

    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        cleanup();
        resolve(true);
      } catch {
        cleanup();
        resolve(false);
      }
    };

    iframe.onerror = () => {
      cleanup();
      resolve(false);
    };

    document.body.append(iframe);
  });
}
