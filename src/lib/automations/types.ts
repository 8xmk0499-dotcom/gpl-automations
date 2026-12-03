export type AutomationStatus = 'active' | 'coming_soon';

export type AutomationExportFormat = 'xlsx' | 'html' | 'csv' | 'json';

export interface AutomationSummaryMetric {
  label: string;
  value: number | string;
  tone: 'neutral' | 'success' | 'warning' | 'danger';
}

export interface SavedReportMeta {
  version: 1;
  runId: string;
  automationId: string;
  automationName: string;
  startedAt: string;
  completedAt: string;
  runDateTimeIst: string;
  durationMs: number;
  status: 'completed' | 'completed_with_issues' | 'failed';
  triggeredBy: 'dashboard' | 'api' | 'cron';
  totalItems: number;
  metrics: AutomationSummaryMetric[];
  summary: Record<string, unknown>;
}

export interface SavedAutomationReport<
  TResult = unknown,
  TSummary extends object = Record<string, unknown>
> extends Omit<SavedReportMeta, 'summary'> {
  summary: TSummary;
  results: TResult[];
  configUsed?: Record<string, unknown>;
}

export interface ExportedFile {
  body: Buffer | string;
  contentType: string;
  filename: string;
}

export interface AutomationPublicInfo {
  id: string;
  name: string;
  shortName: string;
  description: string;
  category: string;
  icon: 'shield-check' | 'globe' | 'activity' | 'file-spreadsheet' | 'bot';
  status: AutomationStatus;
  exportFormats: AutomationExportFormat[];
  supportsBatchRun: boolean;
  supportsConfigEdit: boolean;
}

export interface AutomationDefinition<
  TConfig = unknown,
  TResult = unknown,
  TSummary extends object = Record<string, unknown>
> extends AutomationPublicInfo {
  getDefaultConfig: () => Promise<TConfig>;
  validateConfig: (raw: unknown) => TConfig;
  run: (
    config: TConfig,
    options?: { triggeredBy?: 'dashboard' | 'api' | 'cron' }
  ) => Promise<SavedAutomationReport<TResult, TSummary>>;
  buildMetrics: (summary: TSummary) => AutomationSummaryMetric[];
  exportReport: (
    report: SavedAutomationReport<TResult, TSummary>,
    format: AutomationExportFormat
  ) => Promise<ExportedFile>;
}

export type StorageMode = 'vercel-blob' | 'local-fs' | 'ephemeral-tmp';
