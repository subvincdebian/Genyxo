import { NextRequest, NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:3000';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ orgId: string }> },
) {
  const { orgId } = await context.params;
  const search = request.nextUrl.searchParams.toString();
  const upstreamUrl = `${BACKEND_URL}/billing/org/${encodeURIComponent(orgId)}/dashboard${search ? `?${search}` : ''}`;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  const auth = request.headers.get('authorization');
  if (auth) headers.Authorization = auth;
  const cookie = request.headers.get('cookie');
  if (cookie) headers.Cookie = cookie;

  try {
    const upstream = await fetch(upstreamUrl, {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    const body = await upstream.text();
    return new NextResponse(body, {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    return NextResponse.json(
      { error: 'Billing analytics backend unavailable' },
      { status: 502 },
    );
  }
}
