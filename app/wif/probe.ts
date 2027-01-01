const api = 'https://api.n1.tachy.one';
export const action = 'auth:GetOperatorById';
const ttlSeconds = 300;
const timeoutMs = 5_000;

type Oidc = { getToken(): Promise<string> };
export type Bindings = {
  TACHYON_WIF?: Oidc;
  TACHYON_WIF_CONFIG?: Record<string, unknown>;
};

type Check = { state: 'verified'; checkedAt: number } | { state: 'busy' | 'unavailable' };
type Result = Check | { state: 'off' | 'forbidden' | 'ready' };
type Slot = { scope: string; start: number; until: number; result: Check };

export async function workerBindings(): Promise<Bindings> {
  try {
    return (await import('cloudflare:workers')).env;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ERR_UNSUPPORTED_ESM_URL_SCHEME') {
      return {};
    }
    throw error;
  }
}

function only(values: unknown, expected: string) {
  return Array.isArray(values) && values.length === 1 && values[0] === expected;
}

async function verify(binding: Oidc, appId: string, operatorId: string, signal: AbortSignal) {
  const subjectToken = await binding.getToken();
  if (signal.aborted || typeof subjectToken !== 'string' || !/^\S+$/.test(subjectToken)) return false;

  const options: RequestInit = { redirect: 'manual', cache: 'no-store', credentials: 'omit', signal };
  const exchange = await fetch(api + '/v1/auth/workload-identities/token/exchange', {
    ...options,
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ appId, operatorId, environment: 'production', subjectToken, ttlSeconds }),
  });
  if (!exchange.ok) return false;
  const { tokenType, accessToken, expiresIn } = await exchange.json();
  if (tokenType !== 'Bearer' || expiresIn !== ttlSeconds ||
      typeof accessToken !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(accessToken)) return false;

  // Check the scope locally. Tachyon verifies the signature and the active binding.
  const payload = accessToken.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
  const claims = JSON.parse(atob(payload));
  if (signal.aborted || claims.token_use !== 'workload_identity' || claims.app_id !== appId ||
      claims.environment !== 'production' || claims.tenant_id !== operatorId ||
      typeof claims.sub !== 'string' || !/^sa_[a-z0-9]+$/i.test(claims.sub) ||
      !only(claims.allowed_actions, action)) return false;

  const caller = await fetch(api + '/v1/auth/caller', {
    ...options,
    headers: { authorization: 'Bearer ' + accessToken, 'x-operator-id': operatorId },
  });
  if (!caller.ok) return false;
  const { executor, operatorId: tenant } = await caller.json();
  return tenant === operatorId && executor?.kind === 'workload_identity' &&
    executor.id === claims.sub && only(executor.tenantIds, operatorId) &&
    only(executor.workloadAllowedActions, action);
}

export function createProbe() {
  // Keep request I/O and credentials inside the owning Worker request.
  let slot: Slot | undefined;

  return async function probe(request: Request, env: Bindings): Promise<Result> {
    const { TACHYON_WIF: binding, TACHYON_WIF_CONFIG: config } = env;
    if ((!config && !binding) || config?.environment === 'preview') return { state: 'off' };
    if (config?.environment !== 'production' || config.audience !== api ||
        typeof config.appId !== 'string' || !/^app_[a-z0-9]+$/i.test(config.appId) ||
        typeof config.operatorId !== 'string' || !/^tn_[a-z0-9]+$/i.test(config.operatorId) ||
        typeof binding?.getToken !== 'function') return { state: 'unavailable' };

    if (request.method === 'GET' || request.method === 'HEAD') return { state: 'ready' };
    if (request.method !== 'POST' || request.headers.get('sec-fetch-site') !== 'same-origin') {
      return { state: 'forbidden' };
    }

    const scope = config.appId + '/' + config.operatorId;
    const start = Date.now();
    if (slot?.scope === scope && start >= slot.start && start < slot.until) return slot.result;

    const lease: Slot = { scope, start, until: start + timeoutMs, result: { state: 'busy' } };
    slot = lease;
    const signal = AbortSignal.timeout(timeoutMs);
    const expired = new Promise<boolean>(resolve => {
      signal.addEventListener('abort', () => resolve(false), { once: true });
    });
    const ok = await Promise.race([
      verify(binding, config.appId, config.operatorId, signal),
      expired,
    ]).catch(() => false);
    const checkedAt = Date.now();
    const result: Check = ok ? { state: 'verified', checkedAt } : { state: 'unavailable' };
    if (slot === lease) slot = { scope, start, until: checkedAt + (ok ? 60_000 : 10_000), result };
    return result;
  };
}
