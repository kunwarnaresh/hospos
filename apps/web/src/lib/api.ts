/** A failed request. Status 0 means the server could not be reached. */
export class ApiFailure extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const UNREACHABLE = 'Cannot reach the server. Check your connection and try again.';
const TIMEOUT_MS = 20_000;

/** GET without a body, POST with one. */
export async function api<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ApiFailure(0, UNREACHABLE);
  }
  const reply = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok || reply === null) {
    throw new ApiFailure(response.ok ? 0 : response.status, reply?.error ?? UNREACHABLE);
  }
  return reply as T;
}

export interface AccountDetails {
  tenantId: string;
  business: {
    name: string; businessId: string; billingEmail: string; plan: string; status: string; trialEndsAt: string;
  };
  user: { name: string; email: string; emailVerified: boolean };
  deviceCode: string;
  devices: Array<{ code: string; since: string }>;
}
