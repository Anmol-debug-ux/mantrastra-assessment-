import { releaseResultsSchema } from '@/lib/validation';
import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = releaseResultsSchema.parse(await req.json());
    const store = await getStore();
    const updatedCount = await store.releaseResults({
      resultIds: body.resultIds,
      release: body.release,
      actor: admin,
    });
    return jsonOk({ ok: true, updatedCount });
  } catch (error) {
    return handleApiError(error);
  }
}
