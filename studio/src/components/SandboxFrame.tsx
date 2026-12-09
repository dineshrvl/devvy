/** An iframe showing an HTML document with its scripts running, also inside an editor's webview (lib/frameHtml.ts). */
import { forwardRef, useMemo, type IframeHTMLAttributes } from 'react';
import { frameDocument } from '~/lib/frameHtml';

type Props = Omit<IframeHTMLAttributes<HTMLIFrameElement>, 'src' | 'srcDoc'> & { html: string };

/** An iframe showing `html`; give it a `sandbox` (without allow-same-origin) like any srcdoc frame. */
export const SandboxFrame = forwardRef<HTMLIFrameElement, Props>(function SandboxFrame({ html, ...rest }, ref) {
  const doc = useMemo(() => frameDocument(html), [html]);
  return <iframe ref={ref} {...rest} srcDoc={doc} />;
});
