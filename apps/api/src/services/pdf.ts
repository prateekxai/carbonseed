import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';

/** Latin-1 safe text for the standard PDF fonts (₹ → Rs, smart quotes → plain). */
export function pdfSafe(s: string): string {
  return s
    .replace(/₹/g, 'Rs ')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/[•▪]/g, '-')
    .replace(/CO₂/g, 'CO2')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

export interface PdfWriter {
  doc: PDFDocument;
  page: PDFPage;
  font: PDFFont;
  bold: PDFFont;
  y: number;
  text(s: string, opts?: { size?: number; bold?: boolean; color?: [number, number, number]; x?: number }): void;
  gap(h: number): void;
  table(headers: string[], rows: (string | number | null)[][], widths: number[]): void;
  finish(watermark?: string): Promise<Uint8Array>;
}

const MARGIN = 48;
const A4: [number, number] = [595.28, 841.89];

/** Minimal flowing-text PDF writer on A4 with automatic page breaks. */
export async function createPdf(title: string, subtitle?: string): Promise<PdfWriter> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(title));
  doc.setProducer('Carbonseed');
  doc.setCreator('Carbonseed');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const w: PdfWriter = {
    doc,
    page: doc.addPage(A4),
    font,
    bold,
    y: A4[1] - MARGIN,
    text(s, opts = {}) {
      const size = opts.size ?? 10;
      const f = opts.bold ? bold : font;
      const maxWidth = A4[0] - MARGIN * 2 - ((opts.x ?? MARGIN) - MARGIN);
      const words = pdfSafe(s).split(/\s+/);
      let line = '';
      const lines: string[] = [];
      for (const word of words) {
        const trial = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(trial, size) > maxWidth && line) {
          lines.push(line);
          line = word;
        } else line = trial;
      }
      if (line) lines.push(line);
      for (const l of lines) {
        if (w.y < MARGIN + size) {
          w.page = doc.addPage(A4);
          w.y = A4[1] - MARGIN;
        }
        w.page.drawText(l, { x: opts.x ?? MARGIN, y: w.y - size, size, font: f, color: rgb(...(opts.color ?? [0.06, 0.06, 0.06])) });
        w.y -= size * 1.45;
      }
    },
    gap(h) {
      w.y -= h;
    },
    table(headers, rows, widths) {
      const size = 8;
      const rowH = 14;
      const draw = (cells: (string | number | null)[], isHeader: boolean) => {
        if (w.y < MARGIN + rowH) {
          w.page = doc.addPage(A4);
          w.y = A4[1] - MARGIN;
        }
        let x = MARGIN;
        if (isHeader) w.page.drawRectangle({ x: MARGIN, y: w.y - rowH + 3, width: widths.reduce((a, b) => a + b, 0), height: rowH, color: rgb(0.95, 0.95, 0.95) });
        cells.forEach((c, i) => {
          let s = pdfSafe(c === null || c === undefined ? '-' : String(c));
          const width = widths[i]! - 4;
          const f = isHeader ? bold : font;
          while (s.length > 1 && f.widthOfTextAtSize(s, size) > width) s = s.slice(0, -2) + '…'.replace('…', '.');
          w.page.drawText(s, { x: x + 2, y: w.y - rowH + 7, size, font: f, color: rgb(0.1, 0.1, 0.1) });
          x += widths[i]!;
        });
        w.y -= rowH;
      };
      draw(headers, true);
      for (const r of rows) draw(r, false);
      w.y -= 6;
    },
    async finish(watermark) {
      const pages = doc.getPages();
      pages.forEach((p, i) => {
        p.drawText(pdfSafe(`Carbonseed · ${title} · page ${i + 1} of ${pages.length}`), { x: MARGIN, y: 24, size: 7, font, color: rgb(0.45, 0.45, 0.45) });
        if (watermark) {
          p.drawText(pdfSafe(watermark), { x: 90, y: 300, size: 46, font: bold, color: rgb(0.85, 0.2, 0.2), opacity: 0.18, rotate: { type: 'degrees' as never, angle: 35 } as never });
        }
      });
      return doc.save();
    },
  };
  w.text(title, { size: 18, bold: true });
  if (subtitle) w.text(subtitle, { size: 10, color: [0.35, 0.35, 0.35] });
  w.gap(8);
  return w;
}

/** Placeholder file shown for DEMO documents (no real upload exists). */
export async function demoDocumentPdf(info: { filename: string; kind: string; fields: Record<string, unknown> | null }): Promise<Uint8Array> {
  const w = await createPdf('DEMO DOCUMENT — not a real bill', info.filename);
  w.text('This placeholder stands in for a document in the Carbonseed demo data. All values are fictional.', { color: [0.7, 0.2, 0.2] });
  w.gap(6);
  w.text(`Document type: ${info.kind}`, { bold: true });
  w.gap(4);
  if (info.fields) {
    w.table(
      ['Field', 'Value'],
      Object.entries(info.fields).map(([k, v]) => [k, v === null ? '-' : String(v)]),
      [200, 299],
    );
  }
  return w.finish('DEMO');
}
