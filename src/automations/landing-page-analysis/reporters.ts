import ExcelJS from 'exceljs';
import { LandingPageAnalysisSummary, LandingPageAuditResult } from './types';

function escapeHtml(str: string | undefined | null): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCsvCell(val: string | number | undefined | null): string {
  const str = val == null ? '' : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export interface LandingPageExportOptions {
  includeBeaconClarityGclidIp?: boolean;
}

function hasBeaconClarityGclidIpData(results: LandingPageAuditResult[]): boolean {
  return results.some(
    (r) =>
      r.beaconCode !== undefined ||
      r.clarityCode !== undefined ||
      r.gclid !== undefined ||
      r.ipAddress !== undefined
  );
}

export function isLandingPageRowPassing(
  r: LandingPageAuditResult,
  includeBeaconClarityGclidIp = r.beaconCode !== undefined || r.clarityCode !== undefined
): boolean {
  return (
    r.httpStatusCode === 200 &&
    r.passwordProtection === 'NO' &&
    r.gtmTag === 'Passed' &&
    (!includeBeaconClarityGclidIp ||
      (r.beaconCode === 'Passed' && r.clarityCode === 'Passed')) &&
    r.monotype === 'Passed'
  );
}

export function buildLandingPageSummary(
  results: LandingPageAuditResult[],
  generatedAt: string,
  options?: LandingPageExportOptions
): LandingPageAnalysisSummary {
  const includeBeaconClarityGclidIp =
    options?.includeBeaconClarityGclidIp ?? hasBeaconClarityGclidIpData(results);
  const totalPages = results.length;
  const httpOkPages = results.filter((r) => r.httpStatusCode === 200).length;
  const httpFailedPages = totalPages - httpOkPages;
  const passwordProtectedPages = results.filter((r) => r.passwordProtection === 'Yes').length;
  const gtmPassedPages = results.filter((r) => r.gtmTag === 'Passed').length;
  const monotypePassedPages = results.filter((r) => r.monotype === 'Passed').length;
  const formPassedPages = results.filter((r) => r.formSubmission === 'Passed').length;
  const fullyPassingPages = results.filter((r) =>
    isLandingPageRowPassing(r, includeBeaconClarityGclidIp)
  ).length;

  const avgDesktopSpeed =
    totalPages > 0
      ? Math.round(results.reduce((s, r) => s + (r.desktopPageSpeed || 0), 0) / totalPages)
      : 0;
  const avgMobileSpeed =
    totalPages > 0
      ? Math.round(results.reduce((s, r) => s + (r.mobilePageSpeed || 0), 0) / totalPages)
      : 0;

  const totalFormsDetected = results.reduce((s, r) => s + (r.formsFound?.length || 0), 0);
  const totalApisIntercepted = results.reduce(
    (s, r) => s + (r.apiCallsCaptured?.length || 0),
    0
  );

  return {
    generatedAt,
    totalPages,
    fullyPassingPages,
    httpOkPages,
    httpFailedPages,
    passwordProtectedPages,
    gtmPassedPages,
    ...(includeBeaconClarityGclidIp
      ? {
          beaconPassedPages: results.filter((r) => r.beaconCode === 'Passed').length,
          clarityPassedPages: results.filter((r) => r.clarityCode === 'Passed').length,
          gclidPassedPages: results.filter((r) => r.gclid === 'Passed').length,
          ipPassedPages: results.filter((r) => r.ipAddress === 'Passed').length,
        }
      : {}),
    monotypePassedPages,
    formPassedPages,
    avgDesktopSpeed,
    avgMobileSpeed,
    totalFormsDetected,
    totalApisIntercepted,
  };
}

/**
 * Generates the single-sheet Excel report (`GPL Page Analysis`).
 */
export async function buildLandingPageExcelBuffer(
  results: LandingPageAuditResult[],
  options?: LandingPageExportOptions
): Promise<Buffer> {
  const includeCols = options?.includeBeaconClarityGclidIp ?? hasBeaconClarityGclidIpData(results);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GPL Page Analysis Automation';
  workbook.lastModifiedBy = 'GPL Automations Cloud';
  workbook.created = new Date();
  workbook.modified = new Date();

  const worksheet = workbook.addWorksheet('GPL Page Analysis', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const columns = [
    { header: 'Sr. No.', key: 'srNo', width: 10 },
    { header: 'Page URL', key: 'pageUrl', width: 38 },
    { header: 'HTTP Status', key: 'httpStatus', width: 16 },
    { header: 'Password Protected', key: 'passwordProtection', width: 22 },
    { header: 'GTM-M7T2KZD', key: 'gtmTag', width: 18 },
    ...(includeCols
      ? [
          { header: 'Beacon Code', key: 'beaconCode', width: 16 },
          { header: 'Clarity Code', key: 'clarityCode', width: 16 },
        ]
      : []),
    { header: 'Monotype', key: 'monotype', width: 16 },
    ...(includeCols
      ? [
          { header: 'GCLID', key: 'gclid', width: 16 },
          { header: 'IP Address', key: 'ipAddress', width: 16 },
        ]
      : []),
    { header: 'Form Submission', key: 'formSubmission', width: 22 },
    { header: 'Payload', key: 'payload', width: 36 },
    includeCols
      ? { header: 'API Response', key: 'apiResponse', width: 36 }
      : { header: 'Sub ID', key: 'subId', width: 24 },
    { header: 'SEO Meta Title', key: 'seoMetaTitle', width: 35 },
    { header: 'Meta Description', key: 'metaDescription', width: 45 },
    { header: 'Canonical URL', key: 'canonicalUrl', width: 35 },
    { header: 'Index Follow', key: 'indexFollow', width: 26 },
    { header: 'Other GTM Tags', key: 'otherGtmTags', width: 24 },
    { header: 'Desktop Page Speed', key: 'desktopPageSpeed', width: 22 },
    { header: 'Mobile Page Speed', key: 'mobilePageSpeed', width: 22 },
  ];
  worksheet.columns = columns;

  const headerRow = worksheet.getRow(1);
  headerRow.height = 34;
  headerRow.eachCell((cell) => {
    cell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F2F57' },
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'center',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF0B223F' } },
      bottom: { style: 'medium', color: { argb: 'FF0B223F' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  });

  results.forEach((r, idx) => {
    const row = worksheet.addRow({
      srNo: idx + 1,
      pageUrl: r.pageUrl,
      httpStatus: r.httpStatus,
      passwordProtection: r.passwordProtection,
      gtmTag: r.gtmTag,
      ...(includeCols
        ? {
            beaconCode: r.beaconCode ?? '',
            clarityCode: r.clarityCode ?? '',
          }
        : {}),
      monotype: r.monotype,
      ...(includeCols
        ? {
            gclid: r.gclid ?? '',
            ipAddress: r.ipAddress ?? '',
          }
        : {}),
      formSubmission: r.formSubmission,
      payload: r.payload,
      ...(includeCols
        ? { apiResponse: r.apiResponse }
        : { subId: r.subId || r.apiResponse || 'Not Found' }),
      seoMetaTitle: r.seoMetaTitle,
      metaDescription: r.metaDescription,
      canonicalUrl: r.canonicalUrl,
      indexFollow: r.indexFollow,
      otherGtmTags: r.otherGtmTags,
      desktopPageSpeed: r.desktopPageSpeed,
      mobilePageSpeed: r.mobilePageSpeed,
    });

    row.height = 26;
    const isEven = idx % 2 === 0;

    row.eachCell((cell, colNumber) => {
      const colKey = columns[colNumber - 1]?.key || '';
      cell.font = { name: 'Calibri', size: 10 };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };

      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isEven ? 'FFFFFFFF' : 'FFF8FAFC' },
      };

      if (
        [
          'pageUrl',
          'payload',
          'apiResponse',
          'seoMetaTitle',
          'metaDescription',
          'canonicalUrl',
          'otherGtmTags',
        ].includes(colKey)
      ) {
        cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }

      const cellVal = String(cell.value ?? '');
      const numVal = typeof cell.value === 'number' ? cell.value : parseFloat(cellVal);

      if (cellVal === 'Yes') {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFDC2626' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
      } else if (cellVal === 'NO') {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF16A34A' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
      } else if (
        cellVal.toLowerCase().includes('not found') ||
        cellVal.includes('Too many requests') ||
        cellVal === 'No API Response' ||
        cellVal.startsWith('Error:') ||
        (colKey === 'apiResponse' &&
          (cellVal.includes('"error"') ||
            cellVal.startsWith('HTTP 4') ||
            cellVal.startsWith('HTTP 5')))
      ) {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFDC2626' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
      } else if (colKey === 'desktopPageSpeed' && !Number.isNaN(numVal)) {
        if (numVal >= 80) {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF16A34A' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
        } else {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFDC2626' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        }
      } else if (colKey === 'mobilePageSpeed' && !Number.isNaN(numVal)) {
        if (numVal >= 70) {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF16A34A' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
        } else {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFDC2626' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        }
      } else if (colKey === 'subId') {
        if (!cellVal || cellVal.toLowerCase().includes('not found') || cellVal.includes('Failed')) {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF991B1B' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        } else if (!cellVal.startsWith('Skipped')) {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF166534' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
        }
      } else if (
        cellVal === 'Passed' ||
        cellVal.startsWith('Passed') ||
        cellVal === '200 (Passed)'
      ) {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF166534' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
      } else if (
        cellVal === 'Failed' ||
        cellVal.startsWith('Failed') ||
        cellVal.includes('Failed') ||
        (colKey === 'formSubmission' && cellVal !== 'Passed' && !cellVal.startsWith('Skipped'))
      ) {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF991B1B' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        if (colKey === 'formSubmission') {
          cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        }
      }
    });
  });

  worksheet.columns.forEach((column) => {
    let maxLength = 10;
    if (column.eachCell) {
      column.eachCell({ includeEmpty: false }, (cell) => {
        const val = cell.value ? String(cell.value) : '';
        const lineLen = Math.max(...val.split('\n').map((l) => l.length));
        if (lineLen > maxLength) maxLength = lineLen;
      });
    }
    column.width = Math.min(Math.max(maxLength + 3, 12), 45);
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

function renderCellContent(text: string | undefined | null, maxLen?: number): string {
  if (!text) return '<span class="text-not-found">Not Found</span>';
  const trimmed = text.trim();
  if (trimmed.toLowerCase() === 'not found') {
    return '<span class="text-not-found">Not Found</span>';
  }
  if (trimmed.toLowerCase().includes('not found')) {
    const display = maxLen && text.length > maxLen ? text.substring(0, maxLen) + '...' : text;
    return escapeHtml(display).replace(
      /not found/gi,
      '<span class="text-not-found">Not Found</span>'
    );
  }
  const display = maxLen && text.length > maxLen ? text.substring(0, maxLen) + '...' : text;
  return escapeHtml(display);
}

function renderApiResponseContent(text: string | undefined | null, maxLen: number = 40): string {
  if (!text) return '<span class="text-not-found">Not Found</span>';
  const trimmed = text.trim();
  if (trimmed.toLowerCase() === 'not found' || trimmed.toLowerCase() === 'no api response') {
    return '<span class="text-not-found">' + escapeHtml(trimmed) + '</span>';
  }
  if (
    trimmed.includes('Too many requests') ||
    trimmed.startsWith('Error:') ||
    trimmed.startsWith('HTTP 4') ||
    trimmed.startsWith('HTTP 5') ||
    (trimmed.startsWith('{') && trimmed.includes('"error"'))
  ) {
    const singleLine = trimmed.replace(/\s+/g, ' ');
    const display =
      maxLen && singleLine.length > maxLen ? singleLine.substring(0, maxLen) + '...' : singleLine;
    return '<span class="text-not-found">' + escapeHtml(display) + '</span>';
  }
  const singleLine = trimmed.replace(/\s+/g, ' ');
  const display =
    maxLen && singleLine.length > maxLen ? singleLine.substring(0, maxLen) + '...' : singleLine;
  return escapeHtml(display);
}

export function buildLandingPageHtmlString(
  results: LandingPageAuditResult[],
  summary: LandingPageAnalysisSummary,
  runId: string,
  options?: LandingPageExportOptions
): string {
  const includeCols = options?.includeBeaconClarityGclidIp ?? hasBeaconClarityGclidIpData(results);
  const passRate =
    summary.totalPages > 0
      ? Math.round((summary.fullyPassingPages / summary.totalPages) * 100)
      : 0;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>GPL Landing Page Analysis Report (${escapeHtml(runId)})</title>
  <style>
    :root {
      --primary: #0F2F57;
      --bg: #F8FAFC;
      --surface: #FFFFFF;
      --text: #0F172A;
      --text-muted: #64748B;
      --border: #E2E8F0;
      --pass-bg: #DCFCE7;
      --pass-text: #166534;
      --fail-bg: #FEE2E2;
      --fail-text: #991B1B;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background-color: var(--bg);
      color: var(--text);
      line-height: 1.5;
      padding: 16px;
    }
    .container { max-width: 1400px; margin: 0 auto; }
    header {
      background: linear-gradient(135deg, #0F2F57 0%, #1E3A8A 100%);
      color: white;
      padding: 24px 28px;
      border-radius: 12px;
      margin-bottom: 24px;
      box-shadow: 0 4px 12px rgba(15, 47, 87, 0.15);
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
    }
    .header-title h1 { font-size: 1.5rem; font-weight: 700; letter-spacing: -0.02em; }
    .header-title p { font-size: 0.88rem; color: #CBD5E1; margin-top: 4px; }
    .header-badge {
      background: rgba(255, 255, 255, 0.15);
      padding: 8px 16px;
      border-radius: 9999px;
      font-size: 0.82rem;
      font-weight: 600;
      border: 1px solid rgba(255, 255, 255, 0.25);
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 16px;
      margin-bottom: 24px;
    }
    .kpi-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 18px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .kpi-label { font-size: 0.78rem; text-transform: uppercase; font-weight: 600; color: var(--text-muted); letter-spacing: 0.05em; }
    .kpi-value { font-size: 1.7rem; font-weight: 700; color: var(--primary); }
    .kpi-desc { font-size: 0.78rem; color: var(--text-muted); }
    .controls-bar {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px 18px;
      margin-bottom: 20px;
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
      justify-content: space-between;
    }
    .search-box {
      flex: 1;
      min-width: 240px;
      display: flex;
      align-items: center;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 8px 12px;
    }
    .search-box input { border: none; background: transparent; outline: none; width: 100%; font-size: 0.9rem; color: var(--text); }
    .filter-select, .btn {
      border: 1px solid var(--border);
      background: var(--surface);
      padding: 8px 14px;
      border-radius: 6px;
      font-size: 0.88rem;
      font-weight: 600;
      cursor: pointer;
    }
    .table-container {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow-x: auto;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.05);
      margin-bottom: 30px;
    }
    table { width: 100%; border-collapse: collapse; font-size: 0.84rem; min-width: 1400px; }
    th {
      background: #0F2F57;
      color: white;
      text-align: left;
      padding: 12px 14px;
      font-weight: 600;
      white-space: nowrap;
    }
    td { padding: 11px 14px; border-bottom: 1px solid var(--border); vertical-align: middle; }
    tr.main-row:nth-child(even) td { background-color: #FAFCFE; }
    tr.main-row:hover td { background-color: #F1F5F9; }
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 3px 10px;
      border-radius: 4px;
      font-size: 0.76rem;
      font-weight: 600;
      white-space: nowrap;
    }
    .badge-pass { background-color: var(--pass-bg); color: var(--pass-text); border: 1px solid #BBF7D0; }
    .badge-fail { background-color: var(--fail-bg); color: var(--fail-text); border: 1px solid #FECACA; }
    .text-not-found { color: #DC2626; font-weight: 700; }
    .url-link { color: #1D4ED8; text-decoration: none; font-weight: 500; word-break: break-all; display: inline-block; max-width: 240px; }
    .url-link:hover { text-decoration: underline; }
    .toggle-details-btn {
      background: #EFF6FF;
      color: #1D4ED8;
      border: 1px solid #BFDBFE;
      padding: 5px 10px;
      border-radius: 5px;
      font-size: 0.76rem;
      font-weight: 600;
      cursor: pointer;
    }
    .details-row { display: none; }
    .details-row.active { display: table-row; }
    .details-container {
      background: #F8FAFC;
      padding: 18px 24px;
      border-bottom: 2px solid var(--border);
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: 16px;
    }
    .details-card { background: white; border: 1px solid var(--border); border-radius: 8px; padding: 14px; }
    .details-card h4 { font-size: 0.82rem; text-transform: uppercase; font-weight: 700; color: var(--primary); margin-bottom: 10px; border-bottom: 1px solid var(--border); padding-bottom: 6px; }
    .details-list { list-style: none; font-size: 0.8rem; display: flex; flex-direction: column; gap: 6px; }
    .details-list li { display: flex; justify-content: space-between; gap: 10px; }
    .details-list .lbl { color: var(--text-muted); font-weight: 500; }
    .details-list .val { font-weight: 600; word-break: break-word; text-align: right; }
    .serp-box { font-family: Arial, sans-serif; padding: 10px; border: 1px solid #E2E8F0; border-radius: 6px; }
    .serp-url { font-size: 0.75rem; color: #202124; margin-bottom: 2px; word-break: break-all; }
    .serp-title { font-size: 1rem; color: #1A0DAB; font-weight: 500; margin-bottom: 3px; }
    .serp-desc { font-size: 0.82rem; color: #4D5156; line-height: 1.4; }
    .code-block {
      background: #0F172A;
      color: #E2E8F0;
      padding: 10px 12px;
      border-radius: 6px;
      font-family: monospace;
      font-size: 0.75rem;
      max-height: 220px;
      overflow-y: auto;
      white-space: pre-wrap;
      word-break: break-all;
    }
    @media (max-width: 768px) {
      body { padding: 10px; }
      header { padding: 18px; }
      .table-container { border: none; background: transparent; box-shadow: none; }
      table, thead, tbody, th, td, tr { display: block; min-width: 0; }
      thead tr { position: absolute; top: -9999px; left: -9999px; }
      tr.main-row {
        background: white;
        border: 1px solid var(--border);
        border-radius: 10px;
        margin-bottom: 14px;
        padding: 12px;
      }
      td { border: none; padding: 7px 0; display: flex; justify-content: space-between; align-items: center; text-align: right; border-bottom: 1px dashed #F1F5F9; }
      td:last-child { border-bottom: none; }
      td::before { content: attr(data-label); font-weight: 600; color: var(--text-muted); text-align: left; margin-right: 12px; }
      .details-container { grid-template-columns: 1fr; padding: 12px; }
    }
  </style>
</head>
<body>
<div class="container">
  <header>
    <div class="header-title">
      <h1>Godrej Properties Landing Page Analysis</h1>
      <p>Automated Playwright Quality &amp; Tracking Audit • Generated ${escapeHtml(summary.generatedAt)}</p>
    </div>
    <div class="header-badge">Run ID: ${escapeHtml(runId)}</div>
  </header>

  <div class="kpi-grid">
    <div class="kpi-card">
      <span class="kpi-label">Pages Audited</span>
      <span class="kpi-value">${summary.totalPages}</span>
      <span class="kpi-desc">Landing &amp; Property URLs</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Fully Passing</span>
      <span class="kpi-value" style="color:#16A34A;">${summary.fullyPassingPages}</span>
      <span class="kpi-desc">${passRate}% pass rate</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Forms Detected</span>
      <span class="kpi-value">${summary.totalFormsDetected}</span>
      <span class="kpi-desc">${summary.formPassedPages} form submissions passed</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">${includeCols ? 'APIs Intercepted' : 'Sub IDs Captured'}</span>
      <span class="kpi-value">${
        includeCols
          ? summary.totalApisIntercepted
          : results.filter((r) => {
              const sid = r.subId || '';
              return sid && sid !== 'Not Found' && !sid.startsWith('Skipped');
            }).length
      }</span>
      <span class="kpi-desc">Avg Speed: D ${summary.avgDesktopSpeed} / M ${summary.avgMobileSpeed}</span>
    </div>
  </div>

  <div class="controls-bar">
    <div class="search-box">
      <input type="text" id="searchInput" placeholder="Search by URL, Title, or Tag..." onkeyup="filterTable()">
    </div>
    <div style="display:flex;gap:10px;">
      <select id="statusFilter" class="filter-select" onchange="filterTable()">
        <option value="ALL">All Pages</option>
        <option value="PASS">HTTP 200 Only</option>
        <option value="FAIL">Has Failures</option>
      </select>
      <button class="btn" onclick="window.print()">Print Report</button>
    </div>
  </div>

  <div class="table-container">
    <table id="analysisTable">
      <thead>
        <tr>
          <th>Sr. No.</th>
          <th>Page URL</th>
          <th>HTTP Status</th>
          <th>Password Protected</th>
          <th>GTM-M7T2KZD</th>
          ${includeCols ? '<th>Beacon Code</th><th>Clarity Code</th>' : ''}
          <th>Monotype</th>
          ${includeCols ? '<th>GCLID</th><th>IP Address</th>' : ''}
          <th>Form Submission</th>
          <th>Payload</th>
          <th>${includeCols ? 'API Response' : 'Sub ID'}</th>
          <th>SEO Meta Title</th>
          <th>Meta Description</th>
          <th>Canonical URL</th>
          <th>Index Follow</th>
          <th>Other GTM Tags</th>
          <th>Desktop Page Speed</th>
          <th>Mobile Page Speed</th>
          <th>Inspect</th>
        </tr>
      </thead>
      <tbody>
        ${results
          .map((r, i) => {
            const passClass = (val: string) => {
              if (val === 'Yes') return 'badge-fail';
              if (val === 'NO') return 'badge-pass';
              if (val.toLowerCase().includes('not found')) return 'badge-fail';
              if (
                val.includes('No API Response') ||
                val.includes('Too many requests') ||
                val.startsWith('Error:')
              ) {
                return 'badge-fail';
              }
              return val === 'Passed' || val.startsWith('Passed') || val.includes('200')
                ? 'badge-pass'
                : 'badge-fail';
            };
            const desktopSpeedClass = r.desktopPageSpeed >= 80 ? 'badge-pass' : 'badge-fail';
            const mobileSpeedClass = r.mobilePageSpeed >= 70 ? 'badge-pass' : 'badge-fail';

            return `
            <tr class="main-row" id="row-${i}">
              <td data-label="Sr. No." style="text-align:center;font-weight:600;">${i + 1}</td>
              <td data-label="Page URL"><a href="${escapeHtml(r.pageUrl)}" target="_blank" class="url-link">${escapeHtml(r.pageUrl)}</a></td>
              <td data-label="HTTP Status"><span class="badge ${passClass(r.httpStatus)}">${escapeHtml(r.httpStatus)}</span></td>
              <td data-label="Password Protected"><span class="badge ${passClass(r.passwordProtection)}">${escapeHtml(r.passwordProtection)}</span></td>
              <td data-label="GTM-M7T2KZD"><span class="badge ${passClass(r.gtmTag)}">${escapeHtml(r.gtmTag)}</span></td>
              ${
                includeCols
                  ? `<td data-label="Beacon Code"><span class="badge ${passClass(r.beaconCode || 'Failed')}">${escapeHtml(r.beaconCode || 'Failed')}</span></td>
              <td data-label="Clarity Code"><span class="badge ${passClass(r.clarityCode || 'Failed')}">${escapeHtml(r.clarityCode || 'Failed')}</span></td>`
                  : ''
              }
              <td data-label="Monotype"><span class="badge ${passClass(r.monotype)}">${escapeHtml(r.monotype)}</span></td>
              ${
                includeCols
                  ? `<td data-label="GCLID"><span class="badge ${passClass(r.gclid || 'Failed')}">${escapeHtml(r.gclid || 'Failed')}</span></td>
              <td data-label="IP Address"><span class="badge ${passClass(r.ipAddress || 'Failed')}">${escapeHtml(r.ipAddress || 'Failed')}</span></td>`
                  : ''
              }
              <td data-label="Form Submission"><span class="badge ${passClass(r.formSubmission)}">${escapeHtml(r.formSubmission)}</span></td>
              <td data-label="Payload">${renderCellContent(r.payload, 30)}</td>
              ${
                includeCols
                  ? `<td data-label="API Response">${renderApiResponseContent(r.apiResponse, 35)}</td>`
                  : `<td data-label="Sub ID"><span class="badge ${
                      (r.subId || 'Not Found') !== 'Not Found' &&
                      !(r.subId || '').startsWith('Skipped')
                        ? 'badge-pass'
                        : 'badge-fail'
                    }">${escapeHtml(r.subId || 'Not Found')}</span></td>`
              }
              <td data-label="SEO Meta Title">${renderCellContent(r.seoMetaTitle, 35)}</td>
              <td data-label="Meta Description">${renderCellContent(r.metaDescription, 40)}</td>
              <td data-label="Canonical URL">${renderCellContent(r.canonicalUrl, 35)}</td>
              <td data-label="Index Follow"><span class="badge ${passClass(r.indexFollow)}">${escapeHtml(r.indexFollow)}</span></td>
              <td data-label="Other GTM Tags">${renderCellContent(r.otherGtmTags)}</td>
              <td data-label="Desktop Page Speed"><span class="badge ${desktopSpeedClass}">${r.desktopPageSpeed}</span></td>
              <td data-label="Mobile Page Speed"><span class="badge ${mobileSpeedClass}">${r.mobilePageSpeed}</span></td>
              <td data-label="Inspect"><button class="toggle-details-btn" onclick="toggleDetails(${i})">Details</button></td>
            </tr>
            <tr class="details-row" id="details-${i}">
              <td colspan="${includeCols ? 21 : 17}" style="padding:0;">
                <div class="details-container">
                  <div class="details-card">
                    <h4>Google SERP Snippet Preview</h4>
                    <div class="serp-box">
                      <div class="serp-url">${escapeHtml(r.canonicalUrl || r.pageUrl)}</div>
                      <div class="serp-title">${escapeHtml(r.seoMetaTitle)}</div>
                      <div class="serp-desc">${escapeHtml(r.metaDescription)}</div>
                    </div>
                  </div>
                  <div class="details-card">
                    <h4>Navigation &amp; Cache-Busting</h4>
                    <ul class="details-list">
                      <li><span class="lbl">Busted URL Hit:</span> <span class="val">${escapeHtml(r.bustedUrl)}</span></li>
                      <li><span class="lbl">Busted URL Loaded:</span> <span class="val">${r.bustedUrlLoaded ? 'Passed' : 'Failed'}</span></li>
                      <li><span class="lbl">Load Time:</span> <span class="val">${r.loadTimeMs} ms</span></li>
                    </ul>
                  </div>
                  <div class="details-card">
                    <h4>Telemetry &amp; Monotype Details</h4>
                    <ul class="details-list">
                      <li><span class="lbl">GTM:</span> <span class="val">${escapeHtml(r.gtmInspectionDetails || r.gtmTag)}</span></li>
                      ${
                        includeCols
                          ? `<li><span class="lbl">Clarity:</span> <span class="val">${escapeHtml(r.clarityInspectionDetails || r.clarityCode || '')}</span></li>
                      <li><span class="lbl">Beacon:</span> <span class="val">${escapeHtml(r.beaconInspectionDetails || r.beaconCode || '')}</span></li>`
                          : ''
                      }
                      <li><span class="lbl">Monotype:</span> <span class="val">${escapeHtml(r.monotypeDetails || r.monotype)}</span></li>
                    </ul>
                  </div>
                  <div class="details-card" style="grid-column: 1 / -1;">
                    <h4>${includeCols ? 'Form Payload &amp; API Response' : 'Form Payload &amp; Thank-You Sub ID'}</h4>
                    <div class="code-block">Payload: ${escapeHtml(r.payload)}\n\n${
                      includeCols
                        ? `API Response: ${escapeHtml(r.apiResponse)}`
                        : `Sub ID: ${escapeHtml(r.subId || 'Not Found')}${
                            r.thankYouUrl ? `\nThank-You URL: ${escapeHtml(r.thankYouUrl)}` : ''
                          }`
                    }</div>
                  </div>
                </div>
              </td>
            </tr>`;
          })
          .join('')}
      </tbody>
    </table>
  </div>
</div>
<script>
  function toggleDetails(index) {
    var row = document.getElementById('details-' + index);
    if (row) row.classList.toggle('active');
  }
  function filterTable() {
    var query = document.getElementById('searchInput').value.toLowerCase();
    var filter = document.getElementById('statusFilter').value;
    var rows = document.querySelectorAll('.main-row');
    rows.forEach(function(row, idx) {
      var text = row.innerText.toLowerCase();
      var matchesSearch = text.includes(query);
      var matchesFilter = true;
      if (filter === 'PASS') matchesFilter = text.includes('200') && !text.includes('failed');
      else if (filter === 'FAIL') matchesFilter = text.includes('failed');
      if (matchesSearch && matchesFilter) {
        row.style.display = '';
      } else {
        row.style.display = 'none';
        var details = document.getElementById('details-' + idx);
        if (details) details.classList.remove('active');
      }
    });
  }
</script>
</body>
</html>`;
}

export function buildLandingPageCsvString(
  results: LandingPageAuditResult[],
  options?: LandingPageExportOptions
): string {
  const includeCols = options?.includeBeaconClarityGclidIp ?? hasBeaconClarityGclidIpData(results);
  const headers = [
    'Sr. No.',
    'Page URL',
    'HTTP Status',
    'Password Protected',
    'GTM-M7T2KZD',
    ...(includeCols ? ['Beacon Code', 'Clarity Code'] : []),
    'Monotype',
    ...(includeCols ? ['GCLID', 'IP Address'] : []),
    'Form Submission',
    'Payload',
    includeCols ? 'API Response' : 'Sub ID',
    'SEO Meta Title',
    'Meta Description',
    'Canonical URL',
    'Index Follow',
    'Other GTM Tags',
    'Desktop Page Speed',
    'Mobile Page Speed',
    'Load Time (ms)',
  ];

  const rows = results.map((r, idx) =>
    [
      idx + 1,
      r.pageUrl,
      r.httpStatus,
      r.passwordProtection,
      r.gtmTag,
      ...(includeCols ? [r.beaconCode ?? '', r.clarityCode ?? ''] : []),
      r.monotype,
      ...(includeCols ? [r.gclid ?? '', r.ipAddress ?? ''] : []),
      r.formSubmission,
      r.payload,
      includeCols ? r.apiResponse : r.subId || r.apiResponse || 'Not Found',
      r.seoMetaTitle,
      r.metaDescription,
      r.canonicalUrl,
      r.indexFollow,
      r.otherGtmTags,
      r.desktopPageSpeed,
      r.mobilePageSpeed,
      r.loadTimeMs,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}
