import { NextResponse } from 'next/server';
import { missingConfig, storeMode } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ storage: storeMode(), missing: missingConfig() }, { headers: { 'cache-control': 'no-store' } });
}
