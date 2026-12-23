import ExcelJS from 'exceljs';
import type { DeploymentSanityResult, DeploymentSanitySummary } from './types';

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
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

export function buildDeploymentSanitySummary(
  results: DeploymentSanityResult[],
  generatedAt: string
): DeploymentSanitySummary {
  const totalChecks = results.length;
  const passedChecks = results.filter((r) => r.status === 'passed').length;
  const failedChecks = results.filter((r) => r.status === 'failed').length;
  const skippedChecks = results.filter((r) => r.status === 'skipped').length;
  const gtmRows = results.filter((r) => r.suite === 'GTM');
  const formRows = results.filter((r) => r.suite === 'Forms');
  const clarityRows = results.filter((r) => r.clarityStatus !== undefined);
  const beaconRows = results.filter((r) => r.beaconStatus !== undefined);

  return {
    generatedAt,
    totalChecks,
    passedChecks,
    failedChecks,
    skippedChecks,
    gtmTotal: gtmRows.length,
    gtmPassed: gtmRows.filter((r) => r.status === 'passed').length,
    formsTotal: formRows.length,
    formsPassed: formRows.filter((r) => r.status === 'passed').length,
    clarityTotal: clarityRows.length,
    clarityPassed: clarityRows.filter((r) => r.clarityStatus === 'Passed').length,
    beaconTotal: beaconRows.length,
    beaconPassed: beaconRows.filter((r) => r.beaconStatus === 'Passed').length,
  };
}

export interface DeploymentSanityExportOptions {
  includePayloadAndApi?: boolean;
  reportTitle?: string;
}

function hasPayloadAndApiData(results: DeploymentSanityResult[]): boolean {
  return results.some(
    (r) =>
      r.payloadData !== undefined ||
      r.apiResponseData !== undefined ||
      r.apiStatus !== undefined ||
      r.payloadStatus !== undefined
  );
}

export async function buildDeploymentSanityExcelBuffer(
  results: DeploymentSanityResult[],
  options?: DeploymentSanityExportOptions
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GPL Deployment Sanity Check Automation';
  workbook.lastModifiedBy = 'GPL Automations Cloud';
  workbook.created = new Date();
  workbook.modified = new Date();

  const worksheet = workbook.addWorksheet(
    (options?.reportTitle || 'Deployment Sanity Check').replace(/[\[\]:*?\/\\]/g, '').slice(0, 31) ||
      'Deployment Sanity Check',
    {
      views: [{ state: 'frozen', ySplit: 1 }],
    }
  );

  const includeTrackingCols = results.some(
    (r) => r.clarityStatus !== undefined || r.beaconStatus !== undefined
  );
  const includePayloadAndApiCols =
    options?.includePayloadAndApi ?? hasPayloadAndApiData(results);

  const columns: Array<{ header: string; key: string; width: number }> = [
    { header: 'Sr. No.', key: 'srNo', width: 10 },
    { header: 'Suite', key: 'suite', width: 12 },
    { header: 'Check Name', key: 'name', width: 30 },
    { header: 'URL', key: 'url', width: 48 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'HTTP Status', key: 'httpStatus', width: 14 },
  ];
  if (includeTrackingCols) {
    columns.push(
      { header: 'Microsoft Clarity', key: 'clarityStatus', width: 18 },
      { header: 'Salesforce Beacon', key: 'beaconStatus', width: 20 }
    );
  }
  if (includePayloadAndApiCols) {
    columns.push({ header: 'API Status', key: 'apiStatus', width: 14 });
  }
  columns.push(
    { header: 'Thank-You ID', key: 'thankYouId', width: 22 },
    { header: 'Timestamp', key: 'testedAt', width: 28 },
    { header: 'Details', key: 'details', width: 42 },
    { header: 'Error', key: 'error', width: 40 }
  );

  worksheet.columns = columns;
  const detailsCol = columns.findIndex((c) => c.key === 'details') + 1;
  const errorCol = columns.findIndex((c) => c.key === 'error') + 1;
  const clarityCol = includeTrackingCols
    ? columns.findIndex((c) => c.key === 'clarityStatus') + 1
    : -1;
  const beaconCol = includeTrackingCols
    ? columns.findIndex((c) => c.key === 'beaconStatus') + 1
    : -1;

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
    const rowData: Record<string, unknown> = {
      srNo: r.srNo ?? idx + 1,
      suite: r.suite,
      name: r.name,
      url: r.url,
      status: r.status.toUpperCase(),
      httpStatus: r.httpStatus ?? '',
      thankYouId: r.subId || r.thankYouId || '',
      testedAt: r.testedAt ?? '',
      details: r.details,
      error: r.error ?? '',
    };
    if (includePayloadAndApiCols) {
      rowData.apiStatus = r.apiStatus ?? '';
    }
    if (includeTrackingCols) {
      rowData.clarityStatus = r.clarityStatus ?? 'N/A';
      rowData.beaconStatus = r.beaconStatus ?? 'N/A';
    }

    const row = worksheet.addRow(rowData);

    row.height = 34;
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

      if (colNumber === 3 || colNumber === 4 || colNumber === detailsCol || colNumber === errorCol) {
        cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }

      if (colNumber === 5) {
        if (r.status === 'passed') {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF166534' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
        } else if (r.status === 'failed') {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF991B1B' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        } else {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF92400E' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
        }
      }

      if (includeTrackingCols && (colNumber === clarityCol || colNumber === beaconCol)) {
        const val = colNumber === clarityCol ? r.clarityStatus : r.beaconStatus;
        if (val === 'Passed') {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF166534' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
        } else if (val === 'Failed') {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF991B1B' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        }
      }
    });
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export function buildDeploymentSanityCsvString(
  results: DeploymentSanityResult[],
  options?: DeploymentSanityExportOptions
): string {
  const includeTrackingCols = results.some(
    (r) => r.clarityStatus !== undefined || r.beaconStatus !== undefined
  );
  const includePayloadAndApiCols =
    options?.includePayloadAndApi ?? hasPayloadAndApiData(results);
  const headerFields = [
    'suite',
    'name',
    'url',
    'status',
    'http status',
    ...(includeTrackingCols ? ['microsoft clarity', 'salesforce beacon'] : []),
    'timestamp',
    'details',
    ...(includeTrackingCols ? ['clarity details', 'beacon details'] : []),
    ...(includePayloadAndApiCols ? ['payload/formData', 'api response'] : []),
    'error',
  ];
  const header = headerFields.map(csvCell).join(',');

  const lines = results.map((row) =>
    [
      row.suite,
      row.name,
      row.url,
      row.status,
      row.httpStatus ?? '',
      ...(includeTrackingCols
        ? [row.clarityStatus ?? 'N/A', row.beaconStatus ?? 'N/A']
        : []),
      row.testedAt ?? '',
      row.details ?? '',
      ...(includeTrackingCols ? [row.clarityDetails ?? '', row.beaconDetails ?? ''] : []),
      ...(includePayloadAndApiCols
        ? [row.payloadData ?? '', row.apiResponseData ?? '']
        : []),
      row.error ?? '',
    ]
      .map(csvCell)
      .join(',')
  );

  return [header, ...lines].join('\n');
}

function trackingBadgeHtml(status?: 'Passed' | 'Failed', details?: string): string {
  if (!status) return '<span>N/A</span>';
  const cls = status === 'Passed' ? 'passed' : 'failed';
  const detailBlock = details
    ? `<details><summary>Details</summary><pre>${escapeHtml(details)}</pre></details>`
    : '';
  return `<span class="badge ${cls}">${escapeHtml(status)}</span>${detailBlock}`;
}

export function buildDeploymentSanityHtmlString(
  results: DeploymentSanityResult[],
  summary: DeploymentSanitySummary,
  runId: string,
  options?: DeploymentSanityExportOptions
): string {
  const includeTrackingCols = results.some(
    (r) => r.clarityStatus !== undefined || r.beaconStatus !== undefined
  );
  const includePayloadAndApiCols =
    options?.includePayloadAndApi ?? hasPayloadAndApiData(results);
  const htmlRows = results
    .map(
      (row) => `
    <tr class="${escapeHtml(row.status)}">
      <td>${escapeHtml(row.suite)}</td>
      <td>${escapeHtml(row.name)}</td>
      <td><a href="${escapeHtml(row.url)}" target="_blank" rel="noreferrer">${escapeHtml(row.url)}</a></td>
      <td><span class="badge ${escapeHtml(row.status)}">${escapeHtml(row.status.toUpperCase())}</span></td>
      <td>${escapeHtml(String(row.httpStatus ?? ''))}</td>
      ${
        includeTrackingCols
          ? `<td>${trackingBadgeHtml(row.clarityStatus, row.clarityDetails)}</td>
      <td>${trackingBadgeHtml(row.beaconStatus, row.beaconDetails)}</td>`
          : ''
      }
      <td>${escapeHtml(row.testedAt ?? '')}</td>
      <td>${row.details ? `<details><summary>Open details</summary><pre>${escapeHtml(row.details)}</pre></details>` : ''}</td>
      ${
        includePayloadAndApiCols
          ? `<td>${row.payloadData ? `<details><summary>View payload/formData</summary><pre>${escapeHtml(row.payloadData)}</pre></details>` : ''}</td>
      <td>${row.apiResponseData ? `<details><summary>View API response</summary><pre>${escapeHtml(row.apiResponseData)}</pre></details>` : ''}</td>`
          : ''
      }
      <td>${row.error ? `<details open><summary>Error</summary><pre>${escapeHtml(row.error)}</pre></details>` : ''}</td>
    </tr>`
    )
    .join('');

  const clarityMetricHtml =
    (summary.clarityTotal ?? 0) > 0
      ? `<div class="metric"><strong>${summary.clarityPassed ?? 0}/${summary.clarityTotal}</strong><span>Microsoft Clarity</span></div>`
      : '';
  const beaconMetricHtml =
    (summary.beaconTotal ?? 0) > 0
      ? `<div class="metric"><strong>${summary.beaconPassed ?? 0}/${summary.beaconTotal}</strong><span>Salesforce Beacon</span></div>`
      : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(options?.reportTitle || 'Deployment Sanity Check Report')}</title>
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
    table { width: 100%; min-width: 1360px; border-collapse: collapse; }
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
    <h1>${escapeHtml(options?.reportTitle || 'Deployment Sanity Check Report')}</h1>
    <p>Run ID: ${escapeHtml(runId)} • Generated ${escapeHtml(summary.generatedAt)}. ${
      includeTrackingCols
        ? 'Includes GTM, Microsoft Clarity, Salesforce Beacon, and selected form submission checks.'
        : 'Includes selected form submission, thank-you page sub_id, and GTM checks.'
    }</p>
  </header>
  <main>
    <section class="summary">
      <div class="metric"><strong>${summary.totalChecks}</strong><span>Total checks</span></div>
      <div class="metric"><strong>${summary.passedChecks}</strong><span>Passed</span></div>
      <div class="metric"><strong>${summary.failedChecks}</strong><span>Failed</span></div>
      <div class="metric"><strong>${summary.gtmPassed}/${summary.gtmTotal}</strong><span>GTM tags</span></div>
      <div class="metric"><strong>${summary.formsPassed}/${summary.formsTotal}</strong><span>Forms</span></div>
      ${clarityMetricHtml}
      ${beaconMetricHtml}
    </section>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Suite</th>
            <th>Name</th>
            <th>URL</th>
            <th>Status</th>
            <th>HTTP</th>
            ${
              includeTrackingCols
                ? `<th>Microsoft Clarity</th>
            <th>Salesforce Beacon</th>`
                : ''
            }
            <th>Timestamp</th>
            <th>Details</th>
            ${
              includePayloadAndApiCols
                ? `<th>Payload / formData</th>
            <th>API Response</th>`
                : ''
            }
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
