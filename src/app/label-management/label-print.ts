import JsBarcode from 'jsbarcode';

// Etiketten als Druckseite. Bewusst kein PDF: Browser, die PDFs nicht selbst
// anzeigen, laden die Datei sonst herunter, statt das Druckfenster zu öffnen.
// Alle Maße in Millimetern, Schriftgrößen in Punkt.

export interface PrintLabel {
  article_number: string;
  article_text: string;
  ean?: string;
  brand?: string;
  category?: string;
  tax_code?: number;
  sale_price?: number;
  offer_price?: number;
  use_offer_price?: boolean;
  has_active_offer?: boolean;
}

interface TextOptions {
  bold?: boolean;
  color?: string;
  alignRight?: boolean;
}

const MM_PER_PT = 25.4 / 72;
const FONT = 'Helvetica, Arial, sans-serif';
const RED = '#dc2626';

const measureContext = document.createElement('canvas').getContext('2d')!;

const escapeXml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

// orgaMAX liefert geschützte Leerzeichen, damit wäre kein Umbruch am Wort möglich
const cleanText = (value: string) => value.replace(/\s+/g, ' ').trim();

function textWidth(value: string, pt: number, bold: boolean): number {
  measureContext.font = `${bold ? 'bold ' : ''}100px ${FONT}`;
  return (measureContext.measureText(value).width / 100) * pt * MM_PER_PT;
}

function text(value: string, x: number, y: number, pt: number, options: TextOptions = {}): string {
  return `<text x="${x}" y="${y}" font-size="${pt * MM_PER_PT}"`
    + `${options.bold ? ' font-weight="bold"' : ''}`
    + `${options.alignRight ? ' text-anchor="end"' : ''}`
    + ` fill="${options.color ?? '#000'}">${escapeXml(value)}</text>`;
}

function frame(x: number, y: number, width: number, height: number, stroke: number): string {
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="none" stroke="#000" stroke-width="${stroke}"/>`;
}

function wrapText(value: string, maxWidth: number, pt: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of value.split(' ')) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && textWidth(candidate, pt, true) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  return line ? [...lines, line] : lines;
}

function barcode(ean: string, x: number, y: number, width: number, height: number): string {
  const digits = ean.replace(/\D/g, '');
  const format = ({ 8: 'EAN8', 12: 'UPC', 13: 'EAN13' } as Record<number, string>)[digits.length] ?? 'CODE128';

  try {
    const target: { encodings?: { data: string }[] } = {};
    JsBarcode(target, digits, { format, flat: true, displayValue: false });
    const modules = (target.encodings ?? []).map((encoding) => encoding.data).join('');
    const size = width / modules.length;
    const bars = [...modules.matchAll(/1+/g)]
      .map((bar) => `M${bar.index! * size} 0h${bar[0].length * size}v${height}h${-bar[0].length * size}z`)
      .join('');
    return `<path transform="translate(${x} ${y})" d="${bars}"/>`;
  } catch (error) {
    console.error('Barcode konnte nicht erzeugt werden:', ean, error);
    return '';
  }
}

function priceOf(label: PrintLabel): { price?: number; isOffer: boolean } {
  const isOffer = !!(label.has_active_offer && label.use_offer_price && label.offer_price);
  return { price: isOffer ? label.offer_price : label.sale_price, isOffer };
}

const priceText = (price: number) => `€ ${Number(price).toFixed(2).replace('.', ',')}`;

function taxText(taxCode: number): string {
  const rate = taxCode === 1 ? 19 : taxCode === 2 ? 7 : taxCode;
  return `zzgl. ${rate}% MwSt.`;
}

function smallLabel(label: PrintLabel, x: number, y: number): string {
  const width = 85;
  const right = x + width - 3;
  const parts = [frame(x, y, width, 35, 0.5)];

  wrapText(cleanText(label.article_text), width - 6, 10)
    .slice(0, 2)
    .forEach((line, index) => parts.push(text(line, x + 3, y + 6 + index * 4, 10, { bold: true })));

  parts.push(text(`Art.-Nr.: ${label.article_number}`, x + 3, y + 16, 8));

  if (label.ean) {
    parts.push(text(`EAN: ${label.ean}`, x + 3, y + 20, 7), barcode(label.ean, x + 3, y + 22, 30, 6));
  }

  const { price, isOffer } = priceOf(label);
  if (price) {
    if (isOffer) {
      parts.push(
        `<rect x="${right - 22}" y="${y + 15}" width="22" height="5" fill="${RED}"/>`,
        text('ANGEBOT', right - 20, y + 18.5, 8, { bold: true, color: '#fff' })
      );
    }
    parts.push(text(priceText(price), right, y + (isOffer ? 26 : 24), 16, {
      bold: true, alignRight: true, color: isOffer ? RED : undefined
    }));
    if (label.tax_code) {
      parts.push(text(taxText(label.tax_code), right, y + (isOffer ? 30 : 28), 6, { alignRight: true }));
    }
  }
  return parts.join('');
}

function fullPageLabel(label: PrintLabel): string {
  const left = 30;
  const right = 267;
  const parts = [frame(20, 20, 257, 170, 1)];

  // Schrift verkleinern, bis der Name in eine Zeile passt
  const name = cleanText(label.article_text);
  let namePt = 48;
  while (namePt > 8 && textWidth(name, namePt, true) > right - left) {
    namePt -= 2;
  }
  parts.push(
    text(name, left, 60, namePt, { bold: true }),
    text(`Artikelnummer: ${label.article_number}`, left, 80, 18)
  );

  if (label.ean) {
    parts.push(text(`EAN: ${label.ean}`, left, 100, 16), barcode(label.ean, left, 110, 80, 20));
  }

  const { price, isOffer } = priceOf(label);
  if (price) {
    if (isOffer) {
      parts.push(
        `<rect x="222" y="80" width="50" height="10" fill="${RED}"/>`,
        text('ANGEBOT', 225, 86, 16, { bold: true, color: '#fff' })
      );
    }
    parts.push(text(priceText(price), right, 130, 96, {
      bold: true, alignRight: true, color: isOffer ? RED : undefined
    }));
    if (label.tax_code) {
      parts.push(text(taxText(label.tax_code), right, 145, 14, { alignRight: true }));
    }
  }

  let infoY = 140;
  if (label.brand) {
    parts.push(text(`Marke: ${label.brand}`, left, infoY, 14));
    infoY += 15;
  }
  if (label.category) {
    parts.push(text(`Kategorie: ${cleanText(label.category)}`, left, infoY, 14));
  }
  return parts.join('');
}

function documentHtml(pages: string[], width: number, height: number): string {
  const sheets = pages
    .map((page) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${page}</svg>`)
    .join('');
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Etiketten</title><style>
    @page { size: ${width}mm ${height}mm; margin: 0; }
    html, body { margin: 0; padding: 0; }
    svg { display: block; width: ${width}mm; height: ${height}mm; font-family: ${FONT};
      break-after: page; break-inside: avoid; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    svg:last-child { break-after: auto; }
  </style></head><body>${sheets}</body></html>`;
}

/** DIN A4 hoch, 2 Spalten x 6 Reihen */
export function labelSheetHtml(labels: PrintLabel[]): string {
  const perPage = 12;
  const pages: string[] = [];
  for (let start = 0; start < labels.length; start += perPage) {
    pages.push(labels
      .slice(start, start + perPage)
      .map((label, index) => smallLabel(label, 14 + (index % 2) * 95, 20 + Math.floor(index / 2) * 39))
      .join(''));
  }
  return documentHtml(pages, 210, 297);
}

/** DIN A4 quer, ein Artikel pro Seite */
export function fullPageHtml(labels: PrintLabel[]): string {
  return documentHtml(labels.map(fullPageLabel), 297, 210);
}

/** Öffnet das Druckfenster. Das Promise endet, wenn es wieder geschlossen ist. */
export function printHtml(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    iframe.srcdoc = html;
    iframe.onload = () => {
      const target = iframe.contentWindow!;
      try {
        target.focus();
        target.print();
        resolve();
      } catch (error) {
        reject(error);
      }
      // Manche Browser lesen den Inhalt erst nach print() aus, daher später entfernen
      setTimeout(() => iframe.remove(), 60_000);
    };
    document.body.appendChild(iframe);
  });
}
