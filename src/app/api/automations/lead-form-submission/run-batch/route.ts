import { NextRequest, NextResponse } from 'next/server';
import {
  leadFormSubmissionAutomation,
  LeadFormSettings,
  LeadFormTarget,
} from '@/automations/lead-form-submission';
import { runLeadFormBatch } from '@/automations/lead-form-submission/runner';
import type { FormFieldMap, TestUserPayload } from '@/automations/deployment-sanity-check/lib/types';
import { isRequestAuthenticated } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  if (!(await isRequestAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      targets?: LeadFormTarget[];
      testUser?: TestUserPayload;
      fieldMap?: FormFieldMap;
      settings?: LeadFormSettings;
      runSeed?: number;
    };

    if (!Array.isArray(body.targets) || body.targets.length === 0) {
      return NextResponse.json({ error: 'No targets provided in batch.' }, { status: 400 });
    }

    const validated = leadFormSubmissionAutomation.validateConfig({
      urls: body.targets.map((t) => t.url),
      testUser: body.testUser,
      fieldMap: body.fieldMap,
      settings: body.settings,
    });

    const results = await runLeadFormBatch(
      body.targets,
      validated.testUser,
      validated.fieldMap,
      validated.settings,
      Number.isFinite(body.runSeed) ? body.runSeed : undefined
    );

    return NextResponse.json({
      ok: true,
      results,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lead form batch failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
