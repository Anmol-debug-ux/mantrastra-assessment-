import { generateTempPassword } from '@/lib/utils';
import { createMemberSchema } from '@/lib/validation';
import { requireAdmin } from '@/lib/server/auth';
import { handleApiError, jsonOk } from '@/lib/server/http';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const store = await getStore();
    const [users, settings, recoveryRequests] = await Promise.all([
      store.listUsers(),
      store.getSettings(),
      store.listRecoveryRequests(),
    ]);
    const activeCount = users.filter((u) => u.active).length;
    return jsonOk({
      users,
      activeCount,
      maxActiveAccounts: settings.maxActiveAccounts,
      availableSlots: Math.max(0, settings.maxActiveAccounts - activeCount),
      recoveryRequests,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = createMemberSchema.parse(await req.json());
    const store = await getStore();
    const initialPassword = body.password?.trim() || generateTempPassword(14);
    const { user } = await store.createMemberAccount({
      name: body.name,
      username: body.username,
      password: initialPassword,
      contactEmail: body.contactEmail || undefined,
      actor: admin,
    });
    // Return generated/initial password once over HTTPS to the authenticated admin so they can share it securely.
    return jsonOk({ user, initialPassword }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
