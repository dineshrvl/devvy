import { Nav } from './components/Nav';
import { Hero } from './components/Hero';
import { Features } from './components/Features';
import { ToolsList } from './components/ToolsList';
import { Pricing, Sponsor } from './components/Pricing';
import { Enterprise } from './components/Enterprise';
import { Contact } from './components/Contact';
import { RequestTool } from './components/RequestTool';
import { Download } from './components/Download';
import { Faq } from './components/Faq';
import { Footer } from './components/Footer';
import { SITE } from './config';
import { TOOLS } from './data/tools';
import { Container } from './components/ui';

function FinalCta() {
  return (
    <section className="border-t border-line py-20">
      <Container className="text-center">
        <h2 className="text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Your next {TOOLS.total} tools are one click away</h2>
        <p className="mx-auto mt-4 max-w-xl text-base leading-7 text-fg-muted">No account, no install. Open the app and search for the job you need done.</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <a href={SITE.appUrl} className="btn-primary px-6 py-3 text-base">Open the app, no signup</a>
          <a href="#download" className="btn-ghost px-6 py-3 text-base">Download</a>
        </div>
      </Container>
    </section>
  );
}

export default function App() {
  return (
    <>
      <a href="#features" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-panel focus:px-3 focus:py-2">Skip to content</a>
      <Nav />
      <main>
        <Hero />
        <Features />
        <ToolsList />
        <Pricing />
        <Sponsor />
        <Enterprise />
        <Contact />
        <RequestTool />
        <Download />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
