// v1 tools call the backend with site-relative URLs ("/api/..."), which the CRA dev proxy
// and the packaged app resolved to the backend. Under Vite there is no proxy, so point
// those requests at the backend explicitly. Absolute URLs are left alone.
import axios from 'axios';
import { engineAuthHeader } from '~/platform/engine';

// __DEVVY_BACKEND_URL__ before the build's default: the hosted web app sets it (platform/hosted.ts) so an
// unpaired page never calls a backend on the visitor's computer (platform/localEngine.ts pairs first).
export const BACKEND_URL = globalThis.__DEVVY_ENGINE__?.url ?? globalThis.__DEVVY_HOST__?.backendUrl ?? globalThis.__DEVVY_BACKEND_URL__ ?? process.env.REACT_APP_BACKEND_URL;

let installed = false;
export function installBackendBase() {
  if (installed) return;
  installed = true;
  axios.interceptors.request.use((config) => {
    if (typeof config.url === 'string' && config.url.startsWith('/api/') && !config.baseURL) {
      config.url = `${globalThis.__DEVVY_BACKEND_URL__ ?? BACKEND_URL}${config.url}`;
    }
    // axios does not go through fetch: add the engine's key (or a paired website's token) here too.
    const auth = typeof config.url === 'string' ? engineAuthHeader(config.baseURL ? `${config.baseURL}${config.url}` : config.url) : null;
    if (auth) {
      config.headers = config.headers ?? {};
      if (typeof config.headers.set === 'function') config.headers.set(auth[0], auth[1]);
      else config.headers[auth[0]] = auth[1];
    }
    return config;
  });
}
installBackendBase();

export default axios;
