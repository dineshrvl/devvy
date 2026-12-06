// v1 tools call the backend with site-relative URLs ("/api/..."), which the CRA dev proxy
// and the packaged app resolved to the backend. Under Vite there is no proxy, so point
// those requests at the backend explicitly. Absolute URLs are left alone.
import axios from 'axios';

export const BACKEND_URL = globalThis.__DEVVY_ENGINE__?.url ?? globalThis.__DEVVY_HOST__?.backendUrl ?? process.env.REACT_APP_BACKEND_URL;

let installed = false;
export function installBackendBase() {
  if (installed) return;
  installed = true;
  axios.interceptors.request.use((config) => {
    if (typeof config.url === 'string' && config.url.startsWith('/api/') && !config.baseURL) {
      config.url = `${globalThis.__DEVVY_BACKEND_URL__ ?? BACKEND_URL}${config.url}`;
    }
    return config;
  });
}
installBackendBase();

export default axios;
