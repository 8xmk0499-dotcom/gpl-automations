import path from 'path';
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { PageCheckResult } from '../types';
import { buildReportSummary } from './summary';
import { generateHtmlReport } from './html-reporter';
import { generateExcelReport } from './excel-reporter';

/**
 * Custom Playwright Reporter that collects per-page SSL & Domain expiry attachments
 * across all workers and generates unified HTML and Excel reports once all tests finish.
 */
class SslDomainExpiryReporter implements Reporter {
  private readonly collected = new Map<number, PageCheckResult>();

  onTestEnd(_test: TestCase, result: TestResult): void {
    const attachment = result.attachments.find((a) => a.name === 'expiry-result' && a.body);
    if (!attachment?.body) return;

    try {
      const parsed = JSON.parse(attachment.body.toString('utf-8')) as PageCheckResult;
      this.collected.set(parsed.srNo, parsed);
    } catch (err) {
      console.error('Failed to parse expiry-result attachment:', err);
    }
  }

  async onEnd(): Promise<void> {
    if (this.collected.size === 0) {
      console.warn('No SSL/Domain expiry results were collected; skipping report generation.');
      return;
    }

    const results = Array.from(this.collected.values()).sort((a, b) => a.srNo - b.srNo);
    const summary = buildReportSummary(results);

    const reportsDir = path.join(process.cwd(), 'reports');
    const htmlPath = path.join(reportsDir, 'ssl-domain-expiry-report.html');
    const excelPath = path.join(reportsDir, 'ssl-domain-expiry-report.xlsx');

    const writtenHtmlPath = generateHtmlReport(results, summary, htmlPath);
    const writtenExcelPath = await generateExcelReport(results, summary, excelPath);

    console.log('\n=== GPL SSL & Domain Expiry Reports Generated ===');
    console.log(`Total Audited : ${results.length}`);
    console.log(`HTML Report   : ${writtenHtmlPath}`);
    console.log(`Excel Report  : ${writtenExcelPath}`);
  }
}

export default SslDomainExpiryReporter;
