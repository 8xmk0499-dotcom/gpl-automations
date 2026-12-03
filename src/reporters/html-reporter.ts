import fs from 'fs';
import path from 'path';
import { ExpiryStatus, PageCheckResult, ReportSummary } from '../types';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function statusBadgeLabel(status: ExpiryStatus, daysRemaining: number | null): string {
  if (status === 'error' || daysRemaining === null) return 'Check Failed';
  if (status === 'expired') return `Expired (${Math.abs(daysRemaining)}d ago)`;
  if (status === 'critical') return `Critical (${daysRemaining}d left)`;
  if (status === 'expiring_soon') return `Expiring Soon (${daysRemaining}d left)`;
  return `Valid (${daysRemaining}d left)`;
}

function worstStatus(a: ExpiryStatus, b: ExpiryStatus): ExpiryStatus {
  const rank: Record<ExpiryStatus, number> = {
    valid: 0,
    expiring_soon: 1,
    critical: 2,
    expired: 3,
    error: 4,
  };
  return rank[a] >= rank[b] ? a : b;
}

/**
 * Generates a self-contained, responsive HTML report (desktop table + mobile card layout)
 * featuring the required columns: Sr. No., Page Link, SSL Expiry, Domain Expiry.
 */
export function buildHtmlReportString(
  results: PageCheckResult[],
  summary: ReportSummary
): string {

  const rowsHtml = results
    .map((item) => {
      const rowCategory = worstStatus(item.ssl.status, item.domain.status);
      const sslDays = item.ssl.daysRemaining ?? -999999;
      const domainDays = item.domain.daysRemaining ?? -999999;

      return `
        <tr class="report-row" data-status="${escapeHtml(rowCategory)}" data-sr="${item.srNo}" data-url="${escapeHtml(item.pageLink.toLowerCase())}" data-ssl-days="${sslDays}" data-domain-days="${domainDays}">
          <td class="col-sr" data-label="Sr. No.">
            <span class="sr-pill">${item.srNo}</span>
          </td>
          <td class="col-link" data-label="Page Link">
            <a class="page-link" href="${escapeHtml(item.pageLink)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.pageLink)}</a>
            <div class="meta-sub">
              <span>Host: ${escapeHtml(item.hostname)}</span>
              ${item.httpStatus ? `<span class="dot">•</span><span>HTTP ${item.httpStatus}</span>` : ''}
            </div>
          </td>
          <td class="col-expiry" data-label="SSL Expiry">
            <div class="expiry-date">${escapeHtml(item.ssl.formattedDateTime)}</div>
            <div class="expiry-meta">
              <span class="badge badge-${escapeHtml(item.ssl.status)}">${escapeHtml(
                statusBadgeLabel(item.ssl.status, item.ssl.daysRemaining)
              )}</span>
              ${item.ssl.issuer ? `<span class="sub-detail" title="Certificate Issuer">${escapeHtml(item.ssl.issuer)}</span>` : ''}
            </div>
          </td>
          <td class="col-expiry" data-label="Domain Expiry">
            <div class="expiry-date">${escapeHtml(item.domain.formattedDateTime)}</div>
            <div class="expiry-meta">
              <span class="badge badge-${escapeHtml(item.domain.status)}">${escapeHtml(
                statusBadgeLabel(item.domain.status, item.domain.daysRemaining)
              )}</span>
              ${
                item.domain.registrar
                  ? `<span class="sub-detail" title="Domain Registrar">${escapeHtml(item.domain.registrar)}</span>`
                  : `<span class="sub-detail">${escapeHtml(item.domain.registrableDomain)}</span>`
              }
            </div>
          </td>
        </tr>`;
    })
    .join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>GPL SSL &amp; Domain Expiry Report</title>
  <style>
    :root {
      --bg: #f4f7f6;
      --surface: #ffffff;
      --surface-alt: #f9fbfa;
      --border: #dfe7e3;
      --text: #16241d;
      --text-muted: #5a6d63;
      --brand: #0f5132;
      --brand-light: #e8f3ed;
      --accent: #198754;
      --valid-bg: #e7f6ec;
      --valid-fg: #146c43;
      --soon-bg: #fff6db;
      --soon-fg: #996400;
      --crit-bg: #fde8ea;
      --crit-fg: #b02a37;
      --err-bg: #eef0f3;
      --err-fg: #495057;
      --shadow: 0 8px 24px rgba(15, 45, 30, 0.06);
      --radius: 14px;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
      padding: 24px 16px 48px;
    }

    .container {
      max-width: 1280px;
      margin: 0 auto;
    }

    .header-card {
      background: linear-gradient(135deg, #0b3d26 0%, #146c43 100%);
      color: #ffffff;
      border-radius: var(--radius);
      padding: 24px 28px;
      box-shadow: var(--shadow);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 20px;
    }

    .header-title h1 {
      font-size: clamp(1.25rem, 2.5vw, 1.75rem);
      font-weight: 700;
      letter-spacing: -0.02em;
      margin-bottom: 4px;
    }

    .header-title p {
      font-size: 0.92rem;
      color: rgba(255, 255, 255, 0.85);
    }

    .header-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
    }

    .btn {
      appearance: none;
      border: 1px solid rgba(255, 255, 255, 0.28);
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
      padding: 9px 15px;
      border-radius: 9px;
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.18s ease, transform 0.12s ease;
    }

    .btn:hover { background: rgba(255, 255, 255, 0.24); }
    .btn:active { transform: translateY(1px); }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 14px;
      margin-bottom: 20px;
    }

    .kpi-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 16px 18px;
      box-shadow: 0 2px 10px rgba(15, 45, 30, 0.03);
    }

    .kpi-label {
      font-size: 0.78rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted);
      font-weight: 600;
      margin-bottom: 6px;
    }

    .kpi-value {
      font-size: 1.65rem;
      font-weight: 700;
      color: var(--text);
    }

    .kpi-sub {
      font-size: 0.8rem;
      color: var(--text-muted);
      margin-top: 4px;
    }

    .toolbar {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 14px 16px;
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 16px;
      box-shadow: 0 2px 10px rgba(15, 45, 30, 0.03);
    }

    .search-box {
      flex: 1 1 260px;
      position: relative;
    }

    .search-box input {
      width: 100%;
      padding: 10px 14px;
      border: 1px solid var(--border);
      border-radius: 9px;
      font-size: 0.92rem;
      color: var(--text);
      background: var(--surface-alt);
      outline: none;
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }

    .search-box input:focus {
      border-color: var(--accent);
      background: #ffffff;
      box-shadow: 0 0 0 3px rgba(25, 135, 84, 0.12);
    }

    .filter-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .pill {
      border: 1px solid var(--border);
      background: var(--surface-alt);
      color: var(--text-muted);
      padding: 7px 13px;
      border-radius: 999px;
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .pill:hover { border-color: var(--accent); color: var(--brand); }
    .pill.active {
      background: var(--brand);
      border-color: var(--brand);
      color: #ffffff;
    }

    .table-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      box-shadow: var(--shadow);
      overflow: hidden;
    }

    table {
      width: 100%;
      border-collapse: collapse;
    }

    thead th {
      background: #f1f6f3;
      color: var(--brand);
      font-size: 0.82rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 14px 16px;
      text-align: left;
      border-bottom: 2px solid var(--border);
      cursor: pointer;
      user-select: none;
      white-space: nowrap;
    }

    thead th:hover { background: #e6efe9; }
    thead th.col-sr { text-align: center; width: 88px; }

    tbody tr {
      border-bottom: 1px solid var(--border);
      transition: background 0.12s ease;
    }

    tbody tr:last-child { border-bottom: none; }
    tbody tr:hover { background: #f9fcfa; }

    td {
      padding: 15px 16px;
      vertical-align: top;
      font-size: 0.92rem;
    }

    td.col-sr {
      text-align: center;
      vertical-align: middle;
    }

    .sr-pill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 30px;
      height: 30px;
      padding: 0 8px;
      border-radius: 8px;
      background: var(--brand-light);
      color: var(--brand);
      font-weight: 700;
      font-size: 0.85rem;
    }

    .page-link {
      color: #0b5ed7;
      font-weight: 600;
      text-decoration: none;
      word-break: break-word;
    }

    .page-link:hover { text-decoration: underline; }

    .meta-sub {
      margin-top: 5px;
      font-size: 0.78rem;
      color: var(--text-muted);
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }

    .expiry-date {
      font-weight: 700;
      color: var(--text);
      font-variant-numeric: tabular-nums;
      margin-bottom: 6px;
    }

    .expiry-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }

    .badge {
      display: inline-block;
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
      white-space: nowrap;
    }

    .badge-valid { background: var(--valid-bg); color: var(--valid-fg); }
    .badge-expiring_soon { background: var(--soon-bg); color: var(--soon-fg); }
    .badge-critical, .badge-expired { background: var(--crit-bg); color: var(--crit-fg); }
    .badge-error { background: var(--err-bg); color: var(--err-fg); }

    .sub-detail {
      font-size: 0.78rem;
      color: var(--text-muted);
      max-width: 240px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .empty-state {
      display: none;
      text-align: center;
      padding: 40px 16px;
      color: var(--text-muted);
      font-size: 0.95rem;
    }

    .footer-note {
      margin-top: 16px;
      text-align: center;
      font-size: 0.8rem;
      color: var(--text-muted);
    }

    /* Tablet & Mobile Responsive Layout */
    @media (max-width: 960px) {
      .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }

    @media (max-width: 768px) {
      body { padding: 14px 10px 32px; }
      .header-card { padding: 18px 16px; }
      .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
      .kpi-value { font-size: 1.35rem; }

      .table-card {
        background: transparent;
        border: none;
        box-shadow: none;
      }

      table, thead, tbody, tr, td { display: block; width: 100%; }
      thead { display: none; }

      tbody tr.report-row {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        box-shadow: 0 2px 10px rgba(15, 45, 30, 0.04);
        margin-bottom: 12px;
        padding: 12px 14px;
      }

      tbody td {
        padding: 8px 0;
        border-bottom: 1px dashed var(--border);
        text-align: left !important;
      }

      tbody td:last-child { border-bottom: none; padding-bottom: 2px; }

      tbody td::before {
        content: attr(data-label);
        display: block;
        font-size: 0.72rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-muted);
        margin-bottom: 4px;
      }

      .sub-detail { max-width: 100%; white-space: normal; }
    }

    @media print {
      body { background: #ffffff; padding: 0; }
      .toolbar, .header-actions { display: none; }
      .table-card { box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="container">
    <header class="header-card">
      <div class="header-title">
        <h1>GPL SSL Certificate &amp; Domain Expiry Report</h1>
        <p>Automated Playwright + TypeScript Audit &bull; Generated: ${escapeHtml(summary.generatedAt)}</p>
      </div>
      <div class="header-actions">
        <button class="btn" id="btnExportCsv" type="button">Export CSV</button>
        <button class="btn" onclick="window.print()" type="button">Print / PDF</button>
      </div>
    </header>

    <section class="kpi-grid" aria-label="Audit Summary">
      <div class="kpi-card">
        <div class="kpi-label">Total Pages Audited</div>
        <div class="kpi-value">${summary.totalPages}</div>
        <div class="kpi-sub">Property &amp; portal URLs</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">SSL Certificates Healthy</div>
        <div class="kpi-value" style="color: var(--valid-fg);">${summary.sslHealthy}</div>
        <div class="kpi-sub">${summary.sslExpiringSoon} soon &bull; ${summary.sslCriticalOrExpired + summary.sslErrors} critical/err</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Domains Healthy</div>
        <div class="kpi-value" style="color: var(--valid-fg);">${summary.domainHealthy}</div>
        <div class="kpi-sub">${summary.domainExpiringSoon} soon &bull; ${summary.domainCriticalOrExpired + summary.domainErrors} critical/err</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Visible Rows</div>
        <div class="kpi-value" id="visibleCount">${results.length}</div>
        <div class="kpi-sub">Filtered results</div>
      </div>
    </section>

    <section class="toolbar">
      <div class="search-box">
        <input id="searchInput" type="search" placeholder="Search by page link, hostname, or expiry date..." aria-label="Search report rows" />
      </div>
      <div class="filter-pills" role="group" aria-label="Filter by status">
        <button class="pill active" data-filter="all" type="button">All</button>
        <button class="pill" data-filter="valid" type="button">Healthy</button>
        <button class="pill" data-filter="expiring_soon" type="button">Expiring Soon</button>
        <button class="pill" data-filter="critical" type="button">Critical / Expired</button>
        <button class="pill" data-filter="error" type="button">Errors</button>
      </div>
    </section>

    <main class="table-card">
      <table id="reportTable">
        <thead>
          <tr>
            <th class="col-sr" data-sort="sr">Sr. No. &#8597;</th>
            <th data-sort="url">Page Link &#8597;</th>
            <th data-sort="ssl">SSL Expiry &#8597;</th>
            <th data-sort="domain">Domain Expiry &#8597;</th>
          </tr>
        </thead>
        <tbody id="reportBody">
          ${rowsHtml}
        </tbody>
      </table>
      <div class="empty-state" id="emptyState">No matching pages found for the selected filter.</div>
    </main>

    <p class="footer-note">
      All expiry dates and timestamps are standardized in UTC. SSL checked via Playwright &amp; TLS handshake; Domain checked via RDAP / WHOIS.
    </p>
  </div>

  <script>
    (function () {
      const searchInput = document.getElementById('searchInput');
      const pills = Array.from(document.querySelectorAll('.pill'));
      const tbody = document.getElementById('reportBody');
      const rows = Array.from(tbody.querySelectorAll('tr.report-row'));
      const emptyState = document.getElementById('emptyState');
      const visibleCountEl = document.getElementById('visibleCount');
      let currentFilter = 'all';
      let sortState = { key: 'sr', asc: true };

      function applyFilters() {
        const q = (searchInput.value || '').trim().toLowerCase();
        let shown = 0;

        rows.forEach((row) => {
          const status = row.dataset.status || '';
          const text = row.innerText.toLowerCase();
          const matchesFilter =
            currentFilter === 'all' ||
            (currentFilter === 'critical'
              ? status === 'critical' || status === 'expired'
              : status === currentFilter);
          const matchesQuery = !q || text.includes(q);

          const visible = matchesFilter && matchesQuery;
          row.style.display = visible ? '' : 'none';
          if (visible) shown++;
        });

        visibleCountEl.textContent = String(shown);
        emptyState.style.display = shown === 0 ? 'block' : 'none';
      }

      searchInput.addEventListener('input', applyFilters);

      pills.forEach((pill) => {
        pill.addEventListener('click', () => {
          pills.forEach((p) => p.classList.remove('active'));
          pill.classList.add('active');
          currentFilter = pill.dataset.filter || 'all';
          applyFilters();
        });
      });

      document.querySelectorAll('thead th[data-sort]').forEach((th) => {
        th.addEventListener('click', () => {
          const key = th.dataset.sort;
          if (sortState.key === key) {
            sortState.asc = !sortState.asc;
          } else {
            sortState.key = key;
            sortState.asc = true;
          }

          rows.sort((a, b) => {
            let cmp = 0;
            if (key === 'sr') {
              cmp = Number(a.dataset.sr) - Number(b.dataset.sr);
            } else if (key === 'url') {
              cmp = (a.dataset.url || '').localeCompare(b.dataset.url || '');
            } else if (key === 'ssl') {
              cmp = Number(a.dataset.sslDays) - Number(b.dataset.sslDays);
            } else if (key === 'domain') {
              cmp = Number(a.dataset.domainDays) - Number(b.dataset.domainDays);
            }
            return sortState.asc ? cmp : -cmp;
          });

          rows.forEach((r) => tbody.appendChild(r));
        });
      });

      document.getElementById('btnExportCsv').addEventListener('click', () => {
        const csvRows = [['Sr. No.', 'Page Link', 'SSL Expiry', 'Domain Expiry']];
        rows.forEach((row) => {
          if (row.style.display === 'none') return;
          const sr = row.querySelector('.sr-pill')?.textContent?.trim() || '';
          const link = row.querySelector('.page-link')?.textContent?.trim() || '';
          const expiries = row.querySelectorAll('.expiry-date');
          const ssl = expiries[0]?.textContent?.trim() || '';
          const dom = expiries[1]?.textContent?.trim() || '';
          csvRows.push([sr, link, ssl, dom]);
        });

        const csvContent = csvRows
          .map((cols) => cols.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(','))
          .join('\\r\\n');

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'gpl-ssl-domain-expiry-report.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      });
    })();
  </script>
</body>
</html>
`;

  return html;
}

export function generateHtmlReport(
  results: PageCheckResult[],
  summary: ReportSummary,
  outputPath: string
): string {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const html = buildHtmlReportString(results, summary);
  fs.writeFileSync(outputPath, html, 'utf-8');
  return outputPath;
}
