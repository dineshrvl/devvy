// v1 tools call the backend with site-relative URLs ("/api/..."), which the CRA dev proxy
// and the packaged app resolved to the backend. Under Vite there is no proxy, so point
// those requests at the backend explicitly. Absolute URLs are left alone.
import axios from 'axios';
import { engineAuthHeader } from '~/platform/engine';
import { backendUrl } from '~/platform/api';

/**
 * The backend in use now, read at each call: the desktop app can move its engine to another port and
 * the web app can pair with one after these screens loaded. The hosted web app sets
 * __DEVVY_BACKEND_URL__ (platform/hosted.ts) so an unpaired page never calls a backend on the visitor's
 * computer. One accessor for every request and message: platform/api.ts backendUrl.
 */
export const backendBase = () => backendUrl();

let installed = false;
export function installBackendBase() {
  if (installed) return;
  installed = true;
  axios.interceptors.request.use((config) => {
    if (typeof config.url === 'string' && config.url.startsWith('/api/') && !config.baseURL) {
      config.url = `${backendBase()}${config.url}`;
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
