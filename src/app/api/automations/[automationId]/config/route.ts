import { NextRequest, NextResponse } from 'next/server';
import { getAutomationById } from '@/automations/registry';
import { isRequestAuthenticated } from '@/lib/auth';
import {
  loadAutomationConfig,
  saveAutomationConfig,
} from '@/lib/storage/report-store';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ automationId: string }> }
) {
  if (!(await isRequestAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { automationId } = await context.params;
  const automation = getAutomationById(automationId);
  if (!automation) {
    return NextResponse.json({ error: 'Automation not found' }, { status: 404 });
  }

  const saved = await loadAutomationConfig(automation.id);
  if (saved) {
    return NextResponse.json({
      automationId: automation.id,
      isDefault: false,
      config: saved,
    });
  }

  const defaultConfig = await automation.getDefaultConfig();
  return NextResponse.json({
    automationId: automation.id,
    isDefault: true,
    config: defaultConfig,
  });
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ automationId: string }> }
) {
  if (!(await isRequestAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { automationId } = await context.params;
  const automation = getAutomationById(automationId);
  if (!automation) {
    return NextResponse.json({ error: 'Automation not found' }, { status: 404 });
  }

  try {
    const body = await req.json();
    const validated = automation.validateConfig(body);
    await saveAutomationConfig(automation.id, validated);
    return NextResponse.json({
      ok: true,
      automationId: automation.id,
      isDefault: false,
      config: validated,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid configuration';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ automationId: string }> }
) {
  if (!(await isRequestAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { automationId } = await context.params;
  const automation = getAutomationById(automationId);
  if (!automation) {
    return NextResponse.json({ error: 'Automation not found' }, { status: 404 });
  }

  const defaultConfig = await automation.getDefaultConfig();
  await saveAutomationConfig(automation.id, defaultConfig);
  return NextResponse.json({
    ok: true,
    automationId: automation.id,
    isDefault: true,
    config: defaultConfig,
  });
}
