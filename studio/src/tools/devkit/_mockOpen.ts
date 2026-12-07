/** "Mock" in the API client: turn the response on screen into a new mock endpoint and open Mock API. */
import { useStore } from '~/state/store';
import { endpointFromExchange, setPendingEndpoint } from './_mockApi';

export function mockResponse(request: { method?: string; url?: string }, response: { status?: number; url?: string; headers?: [string, string][]; body?: Uint8Array | string } | null) {
  const raw = response?.body;
  const body = typeof raw === 'string' ? raw : raw ? new TextDecoder('utf-8', { fatal: false }).decode(raw.slice(0, 64 * 1024)) : '';
  setPendingEndpoint(endpointFromExchange({ method: request.method, url: request.url || response?.url, status: response?.status, headers: response?.headers, body }));
  useStore.getState().openEntry('mock-api');
}
