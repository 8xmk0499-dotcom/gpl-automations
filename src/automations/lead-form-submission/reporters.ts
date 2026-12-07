import ExcelJS from 'exceljs';
import type { LeadFormResult, LeadFormSummary } from './types';

function escapeHtml(str: string | undefined | null): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function csvCell(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

function prettyJson(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function buildLeadFormSummary(
  results: LeadFormResult[],
  generatedAt: string
): LeadFormSummary {
  const totalTargets = results.length;
  const passedTargets = results.filter((r) => r.pageStatus === 'passed').length;
  const failedTargets = results.filter((r) => r.pageStatus === 'failed').length;
  const skippedTargets = results.filter((r) => r.pageStatus === 'skipped').length;
  const apiSuccessCount = results.filter((r) => r.apiStatus === 'success').length;
  const payloadPassedCount = results.filter((r) => r.payloadCheckStatus === 'passed').length;
  const idMatchedCount = results.filter((r) => r.thankYouIdMatchesApiId === 'matched').length;

  return {
    generatedAt,
    totalTargets,
    passedTargets,
    failedTargets,
    skippedTargets,
    apiSuccessCount,
    payloadPassedCount,
    idMatchedCount,
  };
}

export async function buildLeadFormExcelBuffer(results: LeadFormResult[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GPL Lead Form Submission Automation';
  workbook.lastModifiedBy = 'GPL Automations Cloud';
  workbook.created = new Date();
  workbook.modified = new Date();

  const worksheet = workbook.addWorksheet('Lead Form Submission', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  worksheet.columns = [
    { header: 'Sr. No.', key: 'srNo', width: 10 },
    { header: 'Page Name', key: 'pageName', width: 32 },
    { header: 'URL', key: 'url', width: 46 },
    { header: 'Status', key: 'pageStatus', width: 13 },
    { header: 'HTTP', key: 'pageHttpStatus', width: 10 },
    { header: 'CTA Type', key: 'entryPointType', width: 14 },
    { header: 'Form Submitted', key: 'formSubmissionStatus', width: 16 },
    { header: 'API Status', key: 'apiStatus', width: 15 },
    { header: 'API HTTP', key: 'apiHttpStatus', width: 12 },
    { header: 'Payload Check', key: 'payloadCheckStatus', width: 15 },
    { header: 'API ID', key: 'apiObjectId', width: 20 },
    { header: 'Thank-You ID', key: 'thankYouPageId', width: 20 },
    { header: 'ID Match', key: 'thankYouIdMatchesApiId', width: 14 },
    { header: 'Submitted Details', key: 'basicSubmittedDetails', width: 38 },
    { header: 'Error / Note', key: 'error', width: 42 },
  ];

  const headerRow = worksheet.getRow(1);
  headerRow.height = 32;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F5132' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF0B3B24' } },
      bottom: { style: 'medium', color: { argb: 'FF0B3B24' } },
      left: { style: 'thin', color: { argb: 'FF1E6E46' } },
      right: { style: 'thin', color: { argb: 'FF1E6E46' } },
    };
  });

  results.forEach((r, idx) => {
    const detailsText = r.basicSubmittedDetails
      ? Object.entries(r.basicSubmittedDetails)
          .map(([k, v]) => `${k}: ${String(v ?? '')}`)
          .join(' | ')
      : '';

    const row = worksheet.addRow({
      srNo: r.srNo ?? idx + 1,
      pageName: r.pageName,
      url: r.url,
      pageStatus: r.pageStatus.toUpperCase(),
      pageHttpStatus: r.pageHttpStatus ?? '',
      entryPointType: r.entryPointType ?? '',
      formSubmissionStatus: r.formSubmissionStatus,
      apiStatus: r.apiStatus,
      apiHttpStatus: r.apiHttpStatus ?? '',
      payloadCheckStatus: r.payloadCheckStatus ?? 'not-fetched',
      apiObjectId: r.apiObjectId ?? '',
      thankYouPageId: r.thankYouPageId || r.leadId || '',
      thankYouIdMatchesApiId: r.thankYouIdMatchesApiId ?? 'not-checked',
      basicSubmittedDetails: detailsText,
      error: r.error ?? '',
    });

    row.height = 32;
    const isEven = idx % 2 === 0;

    row.eachCell((cell, colNumber) => {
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

      if ([2, 3, 14, 15].includes(colNumber)) {
        cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }

      if (colNumber === 4) {
        if (r.pageStatus === 'passed') {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF166534' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
        } else if (r.pageStatus === 'failed') {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF991B1B' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        } else {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF92400E' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
        }
      }
    });
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export function buildLeadFormCsvString(results: LeadFormResult[]): string {
  const header = [
    'srNo',
    'pageName',
    'url',
    'pageStatus',
    'pageHttpStatus',
    'entryPointType',
    'formSubmissionStatus',
    'apiStatus',
    'apiHttpStatus',
    'payloadCheckStatus',
    'apiObjectId',
    'thankYouPageId',
    'thankYouIdMatchesApiId',
    'postSubmitOutcome',
    'submittedDetails',
    'payloadData',
    'apiResponseObjectValues',
    'error',
  ]
    .map(csvCell)
    .join(',');

  const lines = results.map((row) =>
    [
      row.srNo,
      row.pageName,
      row.url,
      row.pageStatus,
      row.pageHttpStatus ?? '',
      row.entryPointType ?? '',
      row.formSubmissionStatus,
      row.apiStatus,
      row.apiHttpStatus ?? '',
      row.payloadCheckStatus ?? 'not-fetched',
      row.apiObjectId ?? '',
      row.thankYouPageId || row.leadId || '',
      row.thankYouIdMatchesApiId ?? 'not-checked',
      row.postSubmitOutcome ?? '',
      row.basicSubmittedDetails ?? '',
      row.payloadData ?? '',
      row.apiResponseObjectValues ?? '',
      row.error ?? '',
    ]
      .map(csvCell)
      .join(',')
  );

  return [header, ...lines].join('\n');
}

export function buildLeadFormHtmlString(
  results: LeadFormResult[],
  summary: LeadFormSummary,
  runId: string
): string {
  const htmlRows = results
    .map(
      (row) => `
    <tr class="${escapeHtml(row.pageStatus)}">
      <td>${row.srNo}</td>
      <td>${escapeHtml(row.pageName)}</td>
      <td><a href="${escapeHtml(row.url)}" target="_blank" rel="noreferrer">${escapeHtml(row.url)}</a></td>
      <td><span class="badge ${escapeHtml(row.pageStatus)}">${escapeHtml(row.pageStatus.toUpperCase())}</span></td>
      <td>${escapeHtml(String(row.pageHttpStatus ?? ''))}</td>
      <td>${escapeHtml(row.entryPointType ?? '')}</td>
      <td>${escapeHtml(row.apiStatus)}${row.apiHttpStatus ? ` (${row.apiHttpStatus})` : ''}</td>
      <td>${escapeHtml(row.payloadCheckStatus ?? 'not-fetched')}</td>
      <td>${escapeHtml(row.apiObjectId || row.thankYouPageId || row.leadId || '')}</td>
      <td>${row.payloadData ? `<details><summary>View payload</summary><pre>${escapeHtml(prettyJson(row.payloadData))}</pre></details>` : ''}</td>
      <td>${row.apiResponseObjectValues ? `<details><summary>View response</summary><pre>${escapeHtml(prettyJson(row.apiResponseObjectValues))}</pre></details>` : ''}</td>
      <td>${row.error ? `<details open><summary>Error</summary><pre>${escapeHtml(row.error)}</pre></details>` : ''}</td>
    </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Lead Form Submission Report</title>
  <style>
    body { margin: 0; font-family: Arial, sans-serif; background: #f4f6fa; color: #172033; }
    header { padding: 24px 28px; background: #ffffff; border-bottom: 1px solid #d8deea; }
    h1 { margin: 0 0 6px; font-size: 24px; }
    p { margin: 0; color: #526173; }
    main { padding: 20px; display: grid; gap: 16px; }
    .summary { display: flex; gap: 10px; flex-wrap: wrap; }
    .metric { background: #fff; border: 1px solid #d8deea; border-radius: 8px; padding: 10px 14px; min-width: 120px; }
    .metric strong { display: block; font-size: 20px; }
    .metric span { color: #526173; font-size: 12px; }
    .table-wrap { overflow: auto; border: 1px solid #d8deea; border-radius: 8px; background: #fff; }
    table { width: 100%; min-width: 1280px; border-collapse: collapse; }
    th, td { padding: 10px; border-bottom: 1px solid #e5e9f2; text-align: left; vertical-align: top; font-size: 13px; }
    th { background: #eef3fb; white-space: nowrap; }
    tr.passed td:first-child { border-left: 5px solid #15803d; }
    tr.failed td:first-child { border-left: 5px solid #b42318; }
    tr.skipped td:first-child { border-left: 5px solid #b45309; }
    .badge { display: inline-block; border-radius: 999px; padding: 3px 8px; font-weight: 700; }
    .badge.passed { background: #dcfce7; color: #166534; }
    .badge.failed { background: #fee2e2; color: #991b1b; }
    .badge.skipped { background: #fef3c7; color: #92400e; }
    pre { margin: 8px 0 0; max-height: 300px; overflow: auto; white-space: pre-wrap; word-break: break-word; font-family: Menlo, Consolas, monospace; font-size: 12px; background: #f8fafc; border: 1px solid #e5e9f2; border-radius: 6px; padding: 10px; }
    a { color: #2563eb; }
  </style>
</head>
<body>
  <header>
    <h1>Lead Form Submission Report</h1>
    <p>Run ID: ${escapeHtml(runId)} • Generated ${escapeHtml(summary.generatedAt)}</p>
  </header>
  <main>
    <section class="summary">
      <div class="metric"><strong>${summary.totalTargets}</strong><span>Total checks</span></div>
      <div class="metric"><strong>${summary.passedTargets}</strong><span>Passed</span></div>
      <div class="metric"><strong>${summary.failedTargets}</strong><span>Failed</span></div>
      <div class="metric"><strong>${summary.skippedTargets}</strong><span>Skipped</span></div>
      <div class="metric"><strong>${summary.apiSuccessCount}</strong><span>API Success</span></div>
      <div class="metric"><strong>${summary.payloadPassedCount}</strong><span>Payload Passed</span></div>
    </section>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Page Name</th>
            <th>URL</th>
            <th>Status</th>
            <th>HTTP</th>
            <th>CTA</th>
            <th>API</th>
            <th>Payload</th>
            <th>Lead / API ID</th>
            <th>Payload JSON</th>
            <th>API Response</th>
            <th>Error</th>
          </tr>
        </thead>
        <tbody>${htmlRows}</tbody>
      </table>
    </div>
  </main>
</body>
</html>`;
}
