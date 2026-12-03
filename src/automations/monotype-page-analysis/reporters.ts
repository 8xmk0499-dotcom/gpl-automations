import ExcelJS from 'exceljs';
import { MonotypePageResult, MonotypeSummary } from './types';

function escapeHtml(str: string | undefined | null): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildMonotypeSummary(
  results: MonotypePageResult[],
  generatedAt: string
): MonotypeSummary {
  const totalPages = results.length;
  const httpOkPages = results.filter((r) => r.httpStatusCode === 200).length;
  const httpFailedPages = totalPages - httpOkPages;
  const unprotectedPages = results.filter((r) => r.passwordProtection === 'NO').length;
  const passwordProtectedPages = totalPages - unprotectedPages;
  const monotypePassedPages = results.filter((r) => r.monotype === 'Passed').length;
  const monotypeFailedPages = totalPages - monotypePassedPages;
  const fullyPassingPages = results.filter(
    (r) =>
      r.httpStatusCode === 200 &&
      r.passwordProtection === 'NO' &&
      r.monotype === 'Passed'
  ).length;

  return {
    generatedAt,
    totalPages,
    fullyPassingPages,
    httpOkPages,
    httpFailedPages,
    unprotectedPages,
    passwordProtectedPages,
    monotypePassedPages,
    monotypeFailedPages,
  };
}

/**
 * Generates the 5-column single-sheet Excel report (`GPL Page Analysis`)
 * matching the exact desktop Monotype Check format.
 */
export async function buildMonotypeExcelBuffer(
  results: MonotypePageResult[]
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GPL Page Analysis Automation';
  workbook.lastModifiedBy = 'GPL Automations Cloud';
  workbook.created = new Date();
  workbook.modified = new Date();

  const worksheet = workbook.addWorksheet('GPL Page Analysis', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  worksheet.columns = [
    { header: 'Sr. No.', key: 'srNo', width: 10 },
    { header: 'Page URL', key: 'pageUrl', width: 45 },
    { header: 'HTTP Status', key: 'httpStatus', width: 18 },
    { header: 'Password Protected', key: 'passwordProtection', width: 22 },
    { header: 'Monotype', key: 'monotype', width: 16 },
  ];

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
      monotype: r.monotype,
    });

    row.height = 26;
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

      if (colNumber === 2) {
        cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }

      const cellVal = String(cell.value ?? '');

      if (colNumber === 4 && cellVal === 'Yes') {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFDC2626' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
      } else if (colNumber === 4 && cellVal === 'NO') {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF16A34A' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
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
        cellVal.includes('Failed')
      ) {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF991B1B' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
      }
    });
  });

  worksheet.columns.forEach((column, idx) => {
    let maxLength = 10;
    if (column.eachCell) {
      column.eachCell({ includeEmpty: false }, (cell) => {
        const val = cell.value ? String(cell.value) : '';
        const lineLen = Math.max(...val.split('\n').map((l) => l.length));
        if (lineLen > maxLength) maxLength = lineLen;
      });
    }
    const maxCap = idx === 1 ? 75 : 30;
    column.width = Math.min(Math.max(maxLength + 3, 12), maxCap);
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Generates a self-contained, mobile-responsive HTML report matching the original Monotype Check report.
 */
export function buildMonotypeHtmlString(
  results: MonotypePageResult[],
  summary: MonotypeSummary,
  runId: string
): string {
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
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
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
    .kpi-label { font-size: 0.8rem; text-transform: uppercase; font-weight: 600; color: var(--text-muted); letter-spacing: 0.05em; }
    .kpi-value { font-size: 1.8rem; font-weight: 700; color: var(--primary); }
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
      box-shadow: 0 1px 4px rgba(0,0,0,0.05);
      margin-bottom: 30px;
    }
    table { width: 100%; border-collapse: collapse; font-size: 0.85rem; min-width: 720px; }
    th {
      background: #0F2F57;
      color: white;
      text-align: left;
      padding: 12px 14px;
      font-weight: 600;
      white-space: nowrap;
    }
    th.center, td.center { text-align: center; }
    td { padding: 12px 14px; border-bottom: 1px solid var(--border); vertical-align: middle; }
    tr.main-row { cursor: pointer; }
    tr.main-row:nth-child(even) td { background-color: #FAFCFE; }
    tr.main-row:hover td { background-color: #F1F5F9; }
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 3px 10px;
      border-radius: 4px;
      font-size: 0.78rem;
      font-weight: 600;
      white-space: nowrap;
    }
    .badge-pass { background-color: var(--pass-bg); color: var(--pass-text); border: 1px solid #BBF7D0; }
    .badge-fail { background-color: var(--fail-bg); color: var(--fail-text); border: 1px solid #FECACA; }
    .url-link { color: #1D4ED8; text-decoration: none; font-weight: 500; word-break: break-all; }
    .url-link:hover { text-decoration: underline; }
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
    .details-card h4 { font-size: 0.85rem; text-transform: uppercase; font-weight: 700; color: var(--primary); margin-bottom: 10px; border-bottom: 1px solid var(--border); padding-bottom: 6px; }
    .details-list { list-style: none; font-size: 0.8rem; display: flex; flex-direction: column; gap: 6px; }
    .details-list li { display: flex; justify-content: space-between; gap: 10px; }
    .details-list .lbl { color: var(--text-muted); font-weight: 500; }
    .details-list .val { font-weight: 600; word-break: break-word; text-align: right; }
    @media (max-width: 768px) {
      body { padding: 10px; }
      header { padding: 18px; }
      .header-title h1 { font-size: 1.25rem; }
      .table-container { border: none; background: transparent; box-shadow: none; }
      table, thead, tbody, th, td, tr { display: block; min-width: 0; }
      thead tr { position: absolute; top: -9999px; left: -9999px; }
      tr.main-row {
        background: white;
        border: 1px solid var(--border);
        border-radius: 10px;
        margin-bottom: 14px;
        padding: 14px;
      }
      td { border: none; padding: 6px 0; display: flex; justify-content: space-between; align-items: center; text-align: right; }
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
      <p>Automated Playwright Monotype &amp; Availability Audit • ${escapeHtml(summary.generatedAt)}</p>
    </div>
    <div class="header-badge">Run: ${escapeHtml(runId)}</div>
  </header>
  <div class="kpi-grid">
    <div class="kpi-card">
      <span class="kpi-label">Pages Audited</span>
      <span class="kpi-value">${summary.totalPages}</span>
      <span class="kpi-desc">Landing &amp; Property URLs</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Fully Passing Pages</span>
      <span class="kpi-value" style="color: #16A34A;">${summary.fullyPassingPages}</span>
      <span class="kpi-desc">${passRate}% success rate</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Unprotected Pages</span>
      <span class="kpi-value">${summary.unprotectedPages}</span>
      <span class="kpi-desc">No password wall detected</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Monotype Passed</span>
      <span class="kpi-value">${summary.monotypePassedPages}</span>
      <span class="kpi-desc">Valid GI Sans typography</span>
    </div>
  </div>
  <div class="controls-bar">
    <div class="search-box">
      <input type="text" id="searchInput" placeholder="Search by URL or Status..." onkeyup="filterTable()">
    </div>
    <div style="display: flex; gap: 10px;">
      <select id="statusFilter" class="filter-select" onchange="filterTable()">
        <option value="ALL">All Pages</option>
        <option value="PASS">All Checks Passed</option>
        <option value="FAIL">Has Failures</option>
      </select>
      <button class="btn" onclick="window.print()">Print Report</button>
    </div>
  </div>
  <div class="table-container">
    <table id="analysisTable">
      <thead>
        <tr>
          <th class="center">Sr. No.</th>
          <th>Page URL</th>
          <th class="center">HTTP Status</th>
          <th class="center">Password Protected</th>
          <th class="center">Monotype</th>
        </tr>
      </thead>
      <tbody>
        ${results
          .map((r, i) => {
            const passClass = (val: string) => {
              if (val === 'Yes') return 'badge-fail';
              if (val === 'NO') return 'badge-pass';
              return val === 'Passed' || val.startsWith('Passed') || val.includes('200')
                ? 'badge-pass'
                : 'badge-fail';
            };
            const isRowPass =
              r.httpStatusCode === 200 &&
              r.passwordProtection === 'NO' &&
              r.monotype === 'Passed';

            return `
          <tr class="main-row" id="row-${i}" data-status="${isRowPass ? 'pass' : 'fail'}" onclick="toggleDetails(${i})">
            <td data-label="Sr. No." class="center" style="font-weight: 600;">${r.srNo}</td>
            <td data-label="Page URL"><a href="${escapeHtml(r.pageUrl)}" target="_blank" rel="noopener noreferrer" class="url-link" onclick="event.stopPropagation()">${escapeHtml(r.pageUrl)}</a></td>
            <td data-label="HTTP Status" class="center"><span class="badge ${passClass(r.httpStatus)}">${escapeHtml(r.httpStatus)}</span></td>
            <td data-label="Password Protected" class="center"><span class="badge ${passClass(r.passwordProtection)}">${escapeHtml(r.passwordProtection)}</span></td>
            <td data-label="Monotype" class="center"><span class="badge ${passClass(r.monotype)}">${escapeHtml(r.monotype)}</span></td>
          </tr>
          <tr class="details-row" id="details-${i}">
            <td colspan="5" style="padding: 0;">
              <div class="details-container">
                <div class="details-card">
                  <h4>HTTP &amp; Password Protection</h4>
                  <ul class="details-list">
                    <li><span class="lbl">HTTP Code:</span> <span class="val">${r.httpStatusCode}</span></li>
                    <li><span class="lbl">Load Time:</span> <span class="val">${r.loadTimeMs} ms</span></li>
                    <li><span class="lbl">Password Protected:</span> <span class="val"><span class="badge ${passClass(r.passwordProtection)}">${escapeHtml(r.passwordProtection)}</span></span></li>
                  </ul>
                  ${r.passwordDetails ? `<div style="margin-top:10px;padding:8px;background:#F1F5F9;border-radius:6px;font-size:0.75rem;color:var(--text-muted);"><strong>Details:</strong> ${escapeHtml(r.passwordDetails)}</div>` : ''}
                </div>
                <div class="details-card">
                  <h4>Monotype Typography Audit</h4>
                  <ul class="details-list">
                    <li><span class="lbl">Monotype Status:</span> <span class="val"><span class="badge ${passClass(r.monotype)}">${escapeHtml(r.monotype)}</span></span></li>
                    <li><span class="lbl">Valid Fonts:</span> <span class="val">Gisans, GI Sans, GI Sans Text, GI Sans Display</span></li>
                  </ul>
                  ${r.monotypeDetails ? `<div style="margin-top:10px;padding:8px;background:#F1F5F9;border-radius:6px;font-size:0.75rem;color:var(--text-muted);"><strong>Inspection:</strong> ${escapeHtml(r.monotypeDetails)}</div>` : ''}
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
      var status = row.getAttribute('data-status');
      var matchesSearch = text.includes(query);
      var matchesFilter = filter === 'ALL' || (filter === 'PASS' && status === 'pass') || (filter === 'FAIL' && status === 'fail');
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

export function buildMonotypeCsvString(results: MonotypePageResult[]): string {
  const header = [
    'Sr. No.',
    'Page URL',
    'HTTP Status',
    'Password Protected',
    'Monotype',
    'Load Time (ms)',
    'Busted URL',
    'Password Details',
    'Monotype Details',
  ];

  const rows = results.map((r) => [
    r.srNo,
    r.pageUrl,
    r.httpStatus,
    r.passwordProtection,
    r.monotype,
    r.loadTimeMs,
    r.bustedUrl,
    r.passwordDetails || '',
    r.monotypeDetails || '',
  ]);

  return [header, ...rows]
    .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
}
