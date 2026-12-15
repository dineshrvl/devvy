import type { ReactNode } from 'react';
import { Nav } from './components/Nav';
import { Home } from './components/Home';
import { Features } from './components/Features';
import { AiPage } from './components/AiEditor';
import { Contribute } from './components/Contribute';
import { Enterprise } from './components/Enterprise';
import { ContactPage } from './components/Contact';
import { RequestTool } from './components/RequestTool';
import { Download } from './components/Download';
import { Faq } from './components/Faq';
import { Footer } from './components/Footer';
import { routeFor, type RouteId } from './routes';

const PAGES: Record<RouteId, () => ReactNode> = {
  home: () => <Home />,
  ai: () => <AiPage />,
  features: () => <Features />,
  contribute: () => <Contribute />,
  download: () => <Download />,
  enterprise: () => <Enterprise />,
  faq: () => <Faq />,
  contact: () => <ContactPage />,
  request: () => <RequestTool />,
};

/** One page of the site, chosen by path: location.pathname in the browser, the route in render(path). */
export default function App({ path }: { path: string }) {
  const route = routeFor(path);
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-panel focus:px-3 focus:py-2">Skip to content</a>
      <Nav current={route.path} />
      <main id="main" className="flex-1">{PAGES[route.id]()}</main>
      <Footer />
    </div>
  );
}
