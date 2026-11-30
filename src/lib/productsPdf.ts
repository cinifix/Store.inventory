import { jsPDF } from 'jspdf';
import { formatManilaDate, formatManilaTimestamp, getManilaToday } from '../../shared/manilaTime';
import type { ProductRecord } from '../../shared/types';
import logoUrl from '../assets/images/Isometric White Block Emblem.png';

interface ProductsPdfOptions {
  rows: ProductRecord[];
  periodLabel: string;
  preparedBy: string;
}

const BRAND_NAME = 'Store Stock & Ledger';
const BRAND_PLUM = [58, 31, 43] as const;
const BRAND_GOLD = [194, 158, 112] as const;
const PAGE_MARGIN = 12;
const COLUMN_WIDTHS = [31, 45, 22, 32, 28, 20, 37, 52];
const COLUMN_LABELS = [
  'PRODUCT CODE',
  'PRODUCT',
  'QUANTITY',
  'PRICE (PHP)',
  'EXPIRATION',
  'DAYS LEFT',
  'STATUS',
  'UPDATED',
];

function money(value: number): string {
  return `PHP ${new Intl.NumberFormat('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)}`;
}

function pdfText(value: string): string {
  return (value || '-').replace(/[\u0000-\u001F]/g, ' ').replace(/₱/g, 'PHP ');
}

async function getLogoDataUrl(): Promise<string> {
  const response = await fetch(logoUrl);
  if (!response.ok) throw new Error('Could not load the brand logo for the PDF.');
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the brand logo.'));
    reader.readAsDataURL(blob);
  });
}

export async function downloadProductsPdf({
  rows,
  periodLabel,
  preparedBy,
}: ProductsPdfOptions): Promise<void> {
  const logo = await getLogoDataUrl();
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const tableWidth = COLUMN_WIDTHS.reduce((sum, width) => sum + width, 0);
  const today = getManilaToday();
  const totalUnits = rows.reduce((sum, product) => sum + product.quantity, 0);
  const inventoryValue = rows.reduce(
    (sum, product) => sum + product.quantity * product.sellingPrice,
    0
  );
  const title = 'Product Inventory Report';

  doc.setProperties({
    title: `${BRAND_NAME} - ${title}`,
    subject: 'Product inventory and expiration report',
    author: BRAND_NAME,
    creator: BRAND_NAME,
  });

  const drawBrandHeader = (continued = false) => {
    const height = continued ? 18 : 42;
    doc.setFillColor(...BRAND_PLUM);
    doc.rect(0, 0, pageWidth, height, 'F');
    doc.setFillColor(...BRAND_GOLD);
    doc.rect(0, height, pageWidth, 1.2, 'F');

    if (continued) {
      doc.addImage(logo, 'PNG', PAGE_MARGIN, 2.5, 13, 13);
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.text(`${BRAND_NAME}  /  ${title}`, 29, 10);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(231, 220, 225);
      doc.text('CONTINUED', pageWidth - PAGE_MARGIN, 10, { align: 'right' });
      return;
    }

    doc.addImage(logo, 'PNG', PAGE_MARGIN, 7, 27, 27);
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(BRAND_NAME.toUpperCase(), 45, 15.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(232, 219, 225);
    doc.text('OPERATIONS  /  PRODUCT INVENTORY', 45, 22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(255, 255, 255);
    doc.text(title, 45, 32);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(232, 219, 225);
    doc.text('GENERATED', pageWidth - PAGE_MARGIN, 13, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(255, 255, 255);
    doc.text(formatManilaDate(today), pageWidth - PAGE_MARGIN, 19, { align: 'right' });
  };

  const drawTableHeader = (y: number) => {
    doc.setFillColor(...BRAND_PLUM);
    doc.roundedRect(PAGE_MARGIN, y, tableWidth, 9, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);
    let x = PAGE_MARGIN;
    COLUMN_LABELS.forEach((label, index) => {
      const align = [2, 3, 5].includes(index) ? 'right' : 'left';
      const textX = align === 'right' ? x + COLUMN_WIDTHS[index] - 2 : x + 2;
      doc.text(label, textX, y + 5.8, { align });
      x += COLUMN_WIDTHS[index];
    });
  };

  drawBrandHeader();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(142, 125, 134);
  doc.text('EXPIRATION DATE RANGE', PAGE_MARGIN, 52);
  doc.text('PREPARED BY', pageWidth - PAGE_MARGIN, 52, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(43, 28, 35);
  doc.text(periodLabel, PAGE_MARGIN, 58);
  doc.text(pdfText(preparedBy), pageWidth - PAGE_MARGIN, 58, { align: 'right' });

  const cards = [
    { label: 'PRODUCT COUNT', value: String(rows.length) },
    { label: 'TOTAL UNITS', value: String(totalUnits) },
    { label: 'RETAIL VALUE AT CURRENT PRICE', value: money(inventoryValue) },
  ];
  const cardGap = 4;
  const cardY = 65;
  const cardHeight = 17;
  const cardWidth = (pageWidth - PAGE_MARGIN * 2 - cardGap * 2) / 3;
  cards.forEach((card, index) => {
    const x = PAGE_MARGIN + index * (cardWidth + cardGap);
    doc.setFillColor(249, 246, 247);
    doc.setDrawColor(232, 224, 228);
    doc.roundedRect(x, cardY, cardWidth, cardHeight, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(142, 125, 134);
    doc.text(card.label, x + 4, cardY + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...BRAND_PLUM);
    doc.text(card.value, x + 4, cardY + 12.5, { maxWidth: cardWidth - 8 });
  });

  let y = 89;
  drawTableHeader(y);
  y += 9;

  rows.forEach((product, rowIndex) => {
    const updated = formatManilaTimestamp(product.updatedAt);
    const cells = [
      pdfText(product.productCode),
      pdfText(product.name),
      String(product.quantity),
      money(product.sellingPrice),
      formatManilaDate(product.expirationDate),
      `${product.daysRemaining}d`,
      pdfText(product.productStatus),
      `${updated.date}\nby ${pdfText(product.updatedByName)}`,
    ];
    const wrapped = cells.map((cell, index) =>
      doc.splitTextToSize(cell, COLUMN_WIDTHS[index] - 4) as string[]
    );
    const maxLines = Math.max(...wrapped.map((lines) => lines.length));
    const rowHeight = Math.max(8, maxLines * 3.5 + 3);

    if (y + rowHeight > pageHeight - 17) {
      doc.addPage();
      drawBrandHeader(true);
      y = 23;
      drawTableHeader(y);
      y += 9;
    }

    if (rowIndex % 2 === 0) {
      doc.setFillColor(250, 248, 249);
      doc.rect(PAGE_MARGIN, y, tableWidth, rowHeight, 'F');
    }
    doc.setDrawColor(235, 230, 232);
    doc.setLineWidth(0.2);
    doc.line(PAGE_MARGIN, y + rowHeight, PAGE_MARGIN + tableWidth, y + rowHeight);

    let x = PAGE_MARGIN;
    wrapped.forEach((lines, index) => {
      const align = [2, 3, 5].includes(index) ? 'right' : 'left';
      doc.setFont('helvetica', index === 3 ? 'bold' : 'normal');
      doc.setFontSize(7.1);
      if (index === 3) {
        doc.setTextColor(...BRAND_PLUM);
      } else {
        doc.setTextColor(55, 45, 50);
      }
      doc.text(lines, align === 'right' ? x + COLUMN_WIDTHS[index] - 2 : x + 2, y + 4.2, {
        lineHeightFactor: 1.15,
        maxWidth: COLUMN_WIDTHS[index] - 4,
        align,
      });
      x += COLUMN_WIDTHS[index];
    });
    y += rowHeight;
  });

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(232, 224, 228);
    doc.setLineWidth(0.25);
    doc.line(PAGE_MARGIN, pageHeight - 12, pageWidth - PAGE_MARGIN, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(142, 125, 134);
    doc.text(`${BRAND_NAME}  |  ${title}`, PAGE_MARGIN, pageHeight - 7);
    doc.text(`Page ${page} of ${pageCount}`, pageWidth - PAGE_MARGIN, pageHeight - 7, {
      align: 'right',
    });
  }

  doc.save(`store-stock-ledger-products-${today}.pdf`);
}
