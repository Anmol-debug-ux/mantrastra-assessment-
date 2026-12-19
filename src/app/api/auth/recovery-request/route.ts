import { recoveryRequestSchema } from '@/lib/validation';
import { ApiError, getClientIp, handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = recoveryRequestSchema.parse(await req.json());
    const store = await getStore();
    const ip = getClientIp(req);
    const allowed = await store.checkRateLimit(`recovery:${ip}`, 6, 30 * 60 * 1000);
    if (!allowed) {
      throw new ApiError(429, 'Too many recovery requests. Please try again later.', 'RATE_LIMITED');
    }
    await store.createRecoveryRequest({
      usernameInput: body.username,
      note: body.note,
    });
    // Always return identical message so attackers cannot enumerate valid usernames
    return jsonOk({
      ok: true,
      message:
        'If your username matches a registered account, the team leader has been notified to assist with password recovery.',
    });
  } catch (error) {
    return handleApiError(error);
  }
}
