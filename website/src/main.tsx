import React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { SITE } from './config';
import { installTry } from './try';
import { installUpdates } from './updates';
import { installWaitlist } from './waitlist';

const root = document.getElementById('root')!;
const app = <React.StrictMode><App path={window.location.pathname} /></React.StrictMode>;
// The production build is prerendered (scripts/prerender.mjs); dev starts empty.
if (root.firstElementChild) hydrateRoot(root, app);
else createRoot(root).render(app);

installTry(new URL(SITE.appUrl).origin);
installUpdates(SITE.updatesApi);
installWaitlist(SITE.contactApi);
