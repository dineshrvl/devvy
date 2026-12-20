/** An iframe showing an HTML document with its scripts running, also inside an editor's webview (lib/frameHtml.ts). */
import { forwardRef, useCallback, useEffect, useMemo, useRef, type IframeHTMLAttributes } from 'react';
import { toast } from 'sonner';
import { frameDocument } from '~/lib/frameHtml';
import { blockedResource, type BlockedResource } from '~/lib/previewHosts';
import { hostConfig, request } from '~/platform/host';

type Props = Omit<IframeHTMLAttributes<HTMLIFrameElement>, 'src' | 'srcDoc'> & { html: string };

const KIND_WORDS: Record<BlockedResource['kind'], string> = {
  script: 'a script', style: 'a stylesheet', font: 'a font', media: 'media', connect: 'a request',
};

/** An iframe showing `html`; give it a `sandbox` (without allow-same-origin) like any srcdoc frame. */
export const SandboxFrame = forwardRef<HTMLIFrameElement, Props>(function SandboxFrame({ html, ...rest }, ref) {
  const doc = useMemo(() => frameDocument(html), [html]);
  const own = useRef<HTMLIFrameElement | null>(null);
  const setRef = useCallback((node: HTMLIFrameElement | null) => {
    own.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  }, [ref]);

  // In the VS Code webview a preview frame inherits the page's content policy. When it blocks a
  // host, offer to allow it (devvy.previewHosts): the extension saves it and rebuilds this view.
  useEffect(() => {
    if (hostConfig()?.kind !== 'vscode') return undefined;
    const offered = new Set<string>();
    const onMessage = (ev: MessageEvent) => {
      if (!own.current || ev.source !== own.current.contentWindow) return;
      const blocked = blockedResource(ev.data);
      if (!blocked || offered.has(blocked.host)) return;
      offered.add(blocked.host);
      toast(`${blocked.host} is blocked in this preview`, {
        id: `devvy-preview-host:${blocked.host}`,
        description: `The preview tried to load ${KIND_WORDS[blocked.kind]} from it. VS Code's content policy blocks hosts a preview has no permission for.`,
        duration: Infinity,
        action: {
          label: 'Allow host',
          onClick: () => {
            request('previewHosts', { op: 'add', host: blocked.host }).catch((e: unknown) => {
              offered.delete(blocked.host);
              toast.error((e as Error)?.message || 'The host could not be allowed.');
            });
          },
        },
        cancel: { label: 'Dismiss', onClick: () => undefined },
      });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  return <iframe ref={setRef} {...rest} srcDoc={doc} />;
});
