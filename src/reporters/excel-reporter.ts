import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import { ExpiryStatus, PageCheckResult, ReportSummary } from '../types';

function getStatusColors(status: ExpiryStatus): { fill: string; font: string } {
  switch (status) {
    case 'valid':
      return { fill: 'FFE8F5E9', font: 'FF1B5E20' };
    case 'expiring_soon':
      return { fill: 'FFFFF8E1', font: 'FF8D6E00' };
    case 'critical':
    case 'expired':
      return { fill: 'FFFFEBEE', font: 'FFB71C1C' };
    case 'error':
    default:
      return { fill: 'FFF3F4F6', font: 'FF4B5563' };
  }
}

/**
 * Generates an Excel (.xlsx) workbook with:
 * - Sheet 1 ("Expiry Report"): exact requested columns (Sr. No., Page Link, SSL Expiry, Domain Expiry)
 * - Sheet 2 ("Detailed Metadata"): technical details (HTTP status, root domain, days remaining, issuer, registrar)
 */
export async function buildExcelBuffer(
  results: PageCheckResult[],
  summary: ReportSummary
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GPL SSL & Domain Expiry Automation';
  workbook.created = new Date();

  // Sheet 1: Exact 4-column report requested by user
  const sheet = workbook.addWorksheet('Expiry Report', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { header: 'Sr. No.', key: 'srNo', width: 10 },
    { header: 'Page Link', key: 'pageLink', width: 58 },
    { header: 'SSL Expiry', key: 'sslExpiry', width: 32 },
    { header: 'Domain Expiry', key: 'domainExpiry', width: 32 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.height = 28;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11, name: 'Calibri' };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F5132' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
      bottom: { style: 'medium', color: { argb: 'FF0A3622' } },
      left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
      right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
    };
  });

  for (const item of results) {
    const row = sheet.addRow({
      srNo: item.srNo,
      pageLink: item.pageLink,
      sslExpiry: item.ssl.formattedDateTime,
      domainExpiry: item.domain.formattedDateTime,
    });
    row.height = 24;

    const srCell = row.getCell('srNo');
    srCell.alignment = { vertical: 'middle', horizontal: 'center' };
    srCell.font = { bold: true, size: 10, name: 'Calibri' };

    const linkCell = row.getCell('pageLink');
    linkCell.value = { text: item.pageLink, hyperlink: item.pageLink };
    linkCell.font = { color: { argb: 'FF0D6EFD' }, underline: true, size: 10, name: 'Calibri' };
    linkCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    const sslCell = row.getCell('sslExpiry');
    const sslColors = getStatusColors(item.ssl.status);
    sslCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: sslColors.fill } };
    sslCell.font = { bold: true, color: { argb: sslColors.font }, size: 10, name: 'Calibri' };
    sslCell.alignment = { vertical: 'middle', horizontal: 'center' };

    const domainCell = row.getCell('domainExpiry');
    const domainColors = getStatusColors(item.domain.status);
    domainCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: domainColors.fill } };
    domainCell.font = { bold: true, color: { argb: domainColors.font }, size: 10, name: 'Calibri' };
    domainCell.alignment = { vertical: 'middle', horizontal: 'center' };

    row.eachCell((cell) => {
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        right: { style: 'thin', color: { argb: 'FFE5E7EB' } },
      };
    });
  }

  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, results.length + 1), column: 4 },
  };

  // Sheet 2: Detailed Metadata & Run Summary
  const detailSheet = workbook.addWorksheet('Detailed Metadata', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  detailSheet.mergeCells('A1:J1');
  const titleCell = detailSheet.getCell('A1');
  titleCell.value = `Godrej Properties (GPL) - SSL & Domain Expiry Audit (${summary.generatedAt})`;
  titleCell.font = { bold: true, size: 13, color: { argb: 'FF0F5132' }, name: 'Calibri' };

  detailSheet.mergeCells('A2:J2');
  const kpiCell = detailSheet.getCell('A2');
  kpiCell.value = `Total Pages: ${summary.totalPages} | SSL Valid: ${summary.sslHealthy} | SSL Expiring/Errors: ${
    summary.sslExpiringSoon + summary.sslCriticalOrExpired + summary.sslErrors
  } | Domain Valid: ${summary.domainHealthy} | Domain Expiring/Errors: ${
    summary.domainExpiringSoon + summary.domainCriticalOrExpired + summary.domainErrors
  }`;
  kpiCell.font = { size: 10, color: { argb: 'FF374151' }, name: 'Calibri' };

  const headers = [
    'Sr. No.',
    'Page Link',
    'Resolved URL',
    'HTTP Status',
    'SSL Expiry',
    'SSL Days Left',
    'SSL Issuer',
    'Domain Expiry',
    'Domain Days Left',
    'Registrar',
  ];

  const detailHeaderRow = detailSheet.getRow(4);
  headers.forEach((h, idx) => {
    const cell = detailHeaderRow.getCell(idx + 1);
    cell.value = h;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  detailHeaderRow.height = 24;

  const colWidths = [10, 48, 48, 13, 28, 15, 28, 28, 17, 30];
  colWidths.forEach((w, idx) => {
    detailSheet.getColumn(idx + 1).width = w;
  });

  results.forEach((item, index) => {
    const r = detailSheet.getRow(5 + index);
    r.values = [
      item.srNo,
      item.pageLink,
      item.resolvedUrl,
      item.httpStatus ?? 'N/A',
      item.ssl.formattedDateTime,
      item.ssl.daysRemaining ?? 'N/A',
      item.ssl.issuer ?? 'N/A',
      item.domain.formattedDateTime,
      item.domain.daysRemaining ?? 'N/A',
      item.domain.registrar ?? 'N/A',
    ];
    r.height = 22;
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function generateExcelReport(
  results: PageCheckResult[],
  summary: ReportSummary,
  outputPath: string
): Promise<string> {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const buffer = await buildExcelBuffer(results, summary);

  try {
    fs.writeFileSync(outputPath, buffer);
    return outputPath;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EBUSY' || code === 'EPERM') {
      const parsed = path.parse(outputPath);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const fallbackPath = path.join(parsed.dir, `${parsed.name}-${stamp}${parsed.ext}`);
      console.warn(
        `Warning: "${outputPath}" is currently open/locked (likely in Excel). Saving to "${fallbackPath}" instead.`
      );
      fs.writeFileSync(fallbackPath, buffer);
      return fallbackPath;
    }
    throw err;
  }
}
