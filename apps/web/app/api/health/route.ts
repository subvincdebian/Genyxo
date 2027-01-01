import { NextResponse } from 'next/server';

export function GET() {
  const revision = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GENYXO_REVISION || '';
  return NextResponse.json({
    status: 'ok',
    revision: /^[a-f0-9]{7,40}$/i.test(revision) ? revision.slice(0, 12) : null,
    mode: process.env.NODE_ENV,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
