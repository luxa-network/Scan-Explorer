import { useEffect, useState } from 'react';
import chains from '../chains.json';

export { chains };
// C always points to the currently selected chain.
export const C = { ...chains[0] };
export const selectChain = id => {
  const c = chains.find(x => x.id === id);
  if (c && c.id !== C.id) { Object.keys(C).forEach(k => delete C[k]); Object.assign(C, c); }
};
export const BONDED = '/cosmos/staking/v1beta1/validators?status=BOND_STATUS_BONDED&pagination.limit=200';

const healthyEndpoints = new Map();
const REQUEST_TIMEOUT_MS = 5000;

const normalizeEndpoint = endpoint => endpoint.replace(/\/+$/, '');
const healthyEndpointKey = (chain, kind) => `${chain.id}:${kind}`;
const getOrderedEndpoints = (chain, kind) => {
  const fallbacks = chain[`${kind}Fallbacks`];
  const endpoints = [chain[kind], ...(Array.isArray(fallbacks) ? fallbacks : [])]
    .filter(endpoint => typeof endpoint === 'string' && endpoint.trim())
    .map(normalizeEndpoint);
  const uniqueEndpoints = [...new Set(endpoints)];
  const healthyEndpoint = healthyEndpoints.get(healthyEndpointKey(chain, kind));
  if (healthyEndpoint && uniqueEndpoints.includes(healthyEndpoint)) {
    return [healthyEndpoint, ...uniqueEndpoints.filter(endpoint => endpoint !== healthyEndpoint)];
  }
  return uniqueEndpoints;
};

export const getPreferredEndpoint = (chain, kind) =>
  getOrderedEndpoints(chain, kind)[0] || '';

export async function withEndpointFallback(chain, kind, connect) {
  const endpoints = getOrderedEndpoints(chain, kind);
  if (!endpoints.length) throw new Error(`${kind.toUpperCase()} endpoint is not configured for this network`);

  let lastError;
  for (const endpoint of endpoints) {
    let timeout;
    try {
      const connection = Promise.resolve().then(() => connect(endpoint));
      const result = await Promise.race([
        connection,
        new Promise((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error(`${kind.toUpperCase()} connection timed out after ${REQUEST_TIMEOUT_MS} ms`)),
            REQUEST_TIMEOUT_MS,
          );
        }),
      ]);
      healthyEndpoints.set(healthyEndpointKey(chain, kind), endpoint);
      return result;
    } catch (error) {
      if (healthyEndpoints.get(healthyEndpointKey(chain, kind)) === endpoint) {
        healthyEndpoints.delete(healthyEndpointKey(chain, kind));
      }
      lastError = error;
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError;
}

export async function fetchWithFallback(chain, kind, path, init = {}) {
  const endpoints = getOrderedEndpoints(chain, kind);
  if (!endpoints.length) throw new Error(`${kind.toUpperCase()} endpoint is not configured for this network`);

  const pathWithSlash = path.startsWith('/') ? path : `/${path}`;
  let lastError;
  let lastResponse = null;
  for (const endpoint of endpoints) {
    const requestController = new AbortController();
    const callerSignal = init.signal;
    const abortRequest = () => requestController.abort();
    if (callerSignal?.aborted) {
      const error = new Error('The request was aborted');
      error.name = 'AbortError';
      throw error;
    }
    callerSignal?.addEventListener('abort', abortRequest, { once: true });
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      requestController.abort();
    }, REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(`${endpoint}${pathWithSlash}`, {
        ...init,
        signal: requestController.signal,
      });
      if (response.status === 429 || response.status >= 500) {
        lastResponse = response;
        lastError = new Error(`${kind.toUpperCase()} request failed (HTTP ${response.status}): ${path}`);
        if (healthyEndpoints.get(healthyEndpointKey(chain, kind)) === endpoint) {
          healthyEndpoints.delete(healthyEndpointKey(chain, kind));
        }
        continue;
      }
      if (response.status < 500) healthyEndpoints.set(healthyEndpointKey(chain, kind), endpoint);
      return response;
    } catch (error) {
      if (callerSignal?.aborted) {
        const abortError = new Error('The request was aborted');
        abortError.name = 'AbortError';
        throw abortError;
      }
      lastError = timedOut
        ? new Error(`${kind.toUpperCase()} request timed out after ${REQUEST_TIMEOUT_MS} ms: ${path}`)
        : error;
      if (healthyEndpoints.get(healthyEndpointKey(chain, kind)) === endpoint) {
        healthyEndpoints.delete(healthyEndpointKey(chain, kind));
      }
    } finally {
      clearTimeout(timeout);
      callerSignal?.removeEventListener('abort', abortRequest);
    }
  }
  if (lastResponse) return lastResponse;
  throw lastError;
}

export const api = async p => {
  const r = await fetchWithFallback(C, 'lcd', p);
  if (!r.ok) throw new Error(r.status + ' ' + p);
  return r.json();
};
export const fmt = u => {
  const d = C.decimals ?? 6, base = 10n ** BigInt(d), amount = BigInt(u);
  const whole = (amount / base).toLocaleString('en-US');
  const fraction = String(amount % base).padStart(d, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
};
export const fmtCompact = (u, fracDigits = 2) => {
  const d = C.decimals ?? 6, base = 10n ** BigInt(d), amount = BigInt(u);
  const precision = 10n ** BigInt(fracDigits);
  const neg = amount < 0n ? '-' : '';
  const abs = amount < 0n ? -amount : amount;
  const units = [
    { val: 1_000_000_000_000n, suffix: 'T' },
    { val: 1_000_000_000n, suffix: 'B' },
    { val: 1_000_000n, suffix: 'M' },
    { val: 1_000n, suffix: 'K' },
  ];
  const wholeUnits = abs / base;

  for (const { val, suffix } of units) {
    if (wholeUnits >= val) {
      const scaled = (abs * precision) / (base * val);
      const intPart = (scaled / precision).toLocaleString('en-US');
      const decPart = String(scaled % precision).padStart(fracDigits, '0');
      const fraction = fracDigits ? `.${decPart}` : '';
      return `${neg}${intPart}${fraction}${suffix}`;
    }
  }

  const scaled = (abs * precision) / base;
  const intPart = (scaled / precision).toLocaleString('en-US');
  const decPart = String(scaled % precision).padStart(fracDigits, '0').replace(/0+$/, '');
  return decPart ? `${neg}${intPart}.${decPart}` : `${neg}${intPart}`;
};
export const short = (s, n = 10) => (s.length > 2 * n + 1 ? s.slice(0, n) + '…' + s.slice(-n) : s);
export const ago = t => {
  const s = Math.max(0, ((Date.now() - new Date(t)) / 1000) | 0);
  return s < 60 ? s + 's ago' : s < 3600 ? ((s / 60) | 0) + 'm ago' : s < 86400 ? ((s / 3600) | 0) + 'h ago' : new Date(t).toLocaleDateString();
};
export const types = t => (t.tx?.body?.messages || []).map(m => String(m['@type']).split('.').pop()).join(', ');
export const ibcDenom = async p =>
  'ibc/' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(p)))].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();

// Loads data when `deps` change; refreshes every `every` ms if given.
export function useApi(load, deps, every) {
  const [s, setS] = useState({ data: null, error: null });
  useEffect(() => {
    let live = true;
    const run = () => load().then(d => live && setS({ data: d, error: null })).catch(e => live && setS(p => ({ ...p, error: e.message })));
    setS({ data: null, error: null });
    run();
    const t = every && setInterval(run, every);
    return () => { live = false; clearInterval(t); };
  }, deps); // eslint-disable-line
  return s;
}
