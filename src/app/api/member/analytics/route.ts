import { computeMemberAnalytics } from '@/lib/domain/evaluation';
import { requireMember } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const member = await requireMember(req);
    const store = await getStore();
    // Strictly released results belonging to the authenticated member only
    const releasedResults = await store.listResults({ uid: member.uid, releasedOnly: true });
    const analytics = computeMemberAnalytics(member, releasedResults);
    return jsonOk({ analytics, releasedCount: releasedResults.length });
  } catch (error) {
    return handleApiError(error);
  }
}
