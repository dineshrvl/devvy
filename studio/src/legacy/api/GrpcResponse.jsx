import React, { useEffect, useRef } from 'react';
import { Icon, IconButton, cn, copyText } from '@/kit';

const SHOWN = 300;
const at = (ms) => (ms === undefined ? '' : ms < 1000 ? `+${Math.round(ms)} ms` : `+${(ms / 1000).toFixed(2)} s`);

/**
 * The messages of a stream in the order they happened: replies, and for a request stream the
 * messages that were sent. Follows the newest message while the call is running.
 */
export function GrpcTimeline({ items, live, showSent }) {
  const list = showSent ? items : items.filter((x) => x.dir === 'in');
  const shown = list.length > SHOWN ? list.slice(-SHOWN) : list;
  const end = useRef(null);
  const box = useRef(null);
  const follow = useRef(true);
  useEffect(() => { if (live && follow.current) end.current?.scrollIntoView?.({ block: 'end' }); }, [list.length, live]);
  const onScroll = () => { const el = box.current; if (el) follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; };

  if (!list.length) return <div className="p-4 text-xs text-fg-subtle">{live ? 'Waiting for the first message.' : 'The server returned no message.'}</div>;
  return (
    <div ref={box} onScroll={onScroll} className="scroll-thin h-full overflow-auto" data-testid="grpc-timeline">
      {list.length > SHOWN && <div className="border-b border-line px-3 py-1.5 text-2xs text-fg-subtle">Showing the last {SHOWN} of {list.length} messages. Copy and Download give all replies.</div>}
      {shown.map((it, i) => {
        const text = it.error ? it.error : JSON.stringify(it.data, null, 2);
        return (
          <div key={`${it.dir}-${it.index}-${i}`} className="group border-b border-line px-3 py-1.5">
            <div className="flex items-center gap-1.5 text-2xs text-fg-subtle">
              <Icon name={it.dir === 'in' ? 'ArrowDownLeft' : 'ArrowUpRight'} size={12} className={it.dir === 'in' ? 'text-ok' : 'text-accent'} />
              <span className="font-medium text-fg-muted">{it.dir === 'in' ? 'Received' : it.pending ? 'Queued' : 'Sent'} {it.index + 1}</span>
              <span className="font-mono">{at(it.atMs)}</span>
              <span className="flex-1" />
              <span className="opacity-0 group-hover:opacity-100"><IconButton label="Copy this message" icon="Copy" onClick={() => copyText(text)} /></span>
            </div>
            <pre className={cn('scroll-thin mt-0.5 max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-xs', it.error ? 'text-danger' : 'text-fg')}>{text}</pre>
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}

/** Response headers or trailers as name / value rows. Values of names ending in -bin are base64. */
export function GrpcPairs({ rows, empty }) {
  if (!rows.length) return <div className="p-4 text-xs text-fg-subtle">{empty}</div>;
  return (
    <div className="scroll-thin h-full overflow-auto">
      <table className="w-full border-collapse text-xs"><tbody>
        {rows.map(([k, v], i) => (
          <tr key={i} className="border-b border-line align-top">
            <td className="w-[35%] whitespace-nowrap px-3 py-1.5 font-mono text-fg-muted">{k}</td>
            <td className="break-all px-3 py-1.5 font-mono text-fg">{v}{k.endsWith('-bin') && <span className="ml-2 font-sans text-2xs text-fg-subtle">base64</span>}</td>
          </tr>
        ))}
      </tbody></table>
    </div>
  );
}
