import {
  Activity,
  Bot,
  FileSpreadsheet,
  Globe,
  ShieldCheck,
} from 'lucide-react';
import { AutomationPublicInfo } from '../lib/automations/types';

export function AutomationIcon({
  icon,
  className = 'h-5 w-5',
}: {
  icon: AutomationPublicInfo['icon'];
  className?: string;
}) {
  switch (icon) {
    case 'activity':
      return <Activity className={className} />;
    case 'globe':
      return <Globe className={className} />;
    case 'file-spreadsheet':
      return <FileSpreadsheet className={className} />;
    case 'bot':
      return <Bot className={className} />;
    case 'shield-check':
    default:
      return <ShieldCheck className={className} />;
  }
}
