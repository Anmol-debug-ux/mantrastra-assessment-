import { getConfigStatus } from '@/lib/server/firebaseAdmin';
import { jsonOk } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

export async function GET() {
  const status = getConfigStatus();
  return jsonOk({
    ...status,
    serverNow: Date.now(),
  });
}
