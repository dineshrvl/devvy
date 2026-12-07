import type { ReactNode } from 'react';
import { Nav } from './components/Nav';
import { Hero } from './components/Hero';
import { Features } from './components/Features';
import { Pricing, Sponsor } from './components/Pricing';
import { Enterprise } from './components/Enterprise';
import { ContactPage } from './components/Contact';
import { RequestTool } from './components/RequestTool';
import { Download } from './components/Download';
import { Faq } from './components/Faq';
import { Footer } from './components/Footer';
import { routeFor, type RouteId } from './routes';

const PAGES: Record<RouteId, () => ReactNode> = {
  home: () => <Hero />,
  features: () => <Features />,
  pricing: () => <Pricing />,
  download: () => <Download />,
  enterprise: () => <Enterprise />,
  sponsor: () => <Sponsor />,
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
