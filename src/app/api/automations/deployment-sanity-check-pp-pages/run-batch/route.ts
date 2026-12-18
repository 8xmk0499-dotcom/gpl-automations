import { NextRequest, NextResponse } from 'next/server';
import type { DeploymentSanityTarget } from '@/automations/deployment-sanity-check';
import type { FormFieldMap, TestUserPayload } from '@/automations/deployment-sanity-check/lib/types';
import { runDeploymentSanityBatch } from '@/automations/deployment-sanity-check/runner';
import { deploymentSanityCheckPpPagesAutomation } from '@/automations/deployment-sanity-check-pp-pages';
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
      targets?: DeploymentSanityTarget[];
      testUser?: TestUserPayload;
      fieldMap?: FormFieldMap;
      startSrNo?: number;
    };

    const validated = deploymentSanityCheckPpPagesAutomation.validateConfig({
      targets: Array.isArray(body.targets) ? body.targets : [],
      testUser: body.testUser,
      fieldMap: body.fieldMap,
    });

    const startSrNo = Number.isFinite(body.startSrNo) ? Math.max(1, Number(body.startSrNo)) : 1;
    const results = await runDeploymentSanityBatch(
      validated.targets,
      startSrNo,
      validated.testUser,
      validated.fieldMap,
      { includeTrackingChecks: false, includePayloadAndApiChecks: false }
    );

    return NextResponse.json({
      ok: true,
      results,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Deployment sanity PP pages batch failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
