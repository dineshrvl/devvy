import { useState } from 'react';
import { ChevronDown, FolderOpen, Play } from 'lucide-react';
import { Window, cn } from '../ui';

const PROTOCOLS = {
  REST: {
    method: 'POST', url: '{{baseUrl}}/v1/orders',
    body: ['{', '  "sku": "DV-856",', '  "qty": 2,', '  "customer": "{{customerId}}"', '}'],
    status: '201 Created', ms: 142, size: '312 B',
    res: [['"id"', '"ord_9f2c41"'], ['"status"', '"confirmed"'], ['"total"', '58.00'], ['"eta"', '"2027-01-04"']],
  },
  GraphQL: {
    method: 'QUERY', url: '{{baseUrl}}/graphql',
    body: ['query Order($id: ID!) {', '  order(id: $id) {', '    status', '    items { sku qty }', '  }', '}'],
    status: '200 OK', ms: 96, size: '188 B',
    res: [['"status"', '"confirmed"'], ['"items"', '[{ "sku": "DV-856", "qty": 2 }]']],
  },
  gRPC: {
    method: 'UNARY', url: 'orders.v1.OrderService/GetOrder',
    body: ['{', '  "order_id": "ord_9f2c41"', '}'],
    status: 'OK (0)', ms: 38, size: '96 B',
    res: [['"orderId"', '"ord_9f2c41"'], ['"state"', '"STATE_CONFIRMED"']],
  },
  WebSocket: {
    method: 'WS', url: 'wss://{{host}}/live/orders',
    body: ['{ "subscribe": "orders" }'],
    status: 'Connected', ms: 61, size: '3 msgs',
    res: [['"event"', '"order.created"'], ['"id"', '"ord_9f2c41"'], ['"at"', '"12:04:51"']],
  },
} as const;
type Proto = keyof typeof PROTOCOLS;

/** A Postman-class API client: collections, environments, protocols, tests. */
export function ApiMock() {
  const [p, setP] = useState<Proto>('REST');
  const d = PROTOCOLS[p];
  return (
    <Window title="API Client — Orders API">
      <div className="flex h-[360px]">
        <aside className="hidden w-40 shrink-0 border-r border-line bg-canvas p-2 text-2xs sm:block">
          <div className="mb-1.5 px-1 font-semibold uppercase tracking-wider text-fg-subtle">Collections</div>
          <div className="flex items-center gap-1.5 px-1 py-1 text-fg"><FolderOpen size={12} className="text-warn" />Orders API</div>
          {[['POST', 'Create order', true], ['GET', 'Get order'], ['GET', 'List orders'], ['DEL', 'Cancel order']].map(([m, n, a]) => (
            <div key={n as string} className={cn('ml-3 flex items-center gap-1.5 rounded px-1.5 py-1', a ? 'bg-hover text-fg' : 'text-fg-muted')}>
              <span className={cn('w-7 font-mono text-[9px] font-bold', m === 'GET' ? 'text-ok' : m === 'DEL' ? 'text-danger' : 'text-warn')}>{m}</span>{n}
            </div>
          ))}
          <div className="mt-4 mb-1.5 px-1 font-semibold uppercase tracking-wider text-fg-subtle">Environment</div>
          <div className="flex items-center justify-between rounded border border-line bg-panel px-1.5 py-1 text-fg">Staging<ChevronDown size={11} /></div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex gap-1 border-b border-line px-2 pt-1.5">
            {(Object.keys(PROTOCOLS) as Proto[]).map((k) => (
              <button key={k} type="button" onClick={() => setP(k)} aria-pressed={p === k}
                className={cn('rounded-t-md border-b-2 px-2.5 py-1 text-2xs font-medium', p === k ? 'border-accent text-fg' : 'border-transparent text-fg-subtle hover:text-fg')}>{k}</button>
            ))}
          </div>
          <div className="flex items-center gap-2 p-2">
            <span className="rounded-md bg-warn/15 px-2 py-1.5 font-mono text-[10px] font-bold text-warn">{d.method}</span>
            <span className="min-w-0 flex-1 truncate rounded-md border border-line bg-canvas px-2 py-1.5 font-mono text-2xs text-fg">
              {d.url.split(/(\{\{\w+\}\})/).map((s, i) => /^\{\{/.test(s) ? <span key={i} className="text-accent">{s}</span> : s)}
            </span>
            <span className="flex items-center gap-1 rounded-md bg-accent px-2.5 py-1.5 text-2xs font-semibold text-accent-fg"><Play size={11} />Send</span>
          </div>
          <div className="flex gap-3 border-b border-line px-3 text-2xs text-fg-subtle">
            {['Params', 'Headers', 'Body', 'Auth', 'Scripts', 'Tests'].map((t) => <span key={t} className={cn('pb-1.5', t === 'Body' && 'border-b-2 border-accent text-fg')}>{t}</span>)}
          </div>
          <div className="grid min-h-0 flex-1 grid-rows-2 sm:grid-cols-2 sm:grid-rows-1">
            <pre className="overflow-hidden border-b border-line p-3 font-mono text-[10.5px] leading-[18px] text-fg-muted sm:border-b-0 sm:border-r">
              {d.body.map((l, i) => <div key={i}>{l.split(/(\{\{\w+\}\})/).map((s, j) => /^\{\{/.test(s) ? <span key={j} className="text-accent">{s}</span> : s)}</div>)}
            </pre>
            <div className="flex min-h-0 flex-col">
              <div className="flex items-center gap-3 border-b border-line px-3 py-1.5 text-[10px]">
                <span className="font-semibold text-ok">{d.status}</span>
                <span className="text-fg-subtle">{d.ms} ms</span>
                <span className="text-fg-subtle">{d.size}</span>
                <span className="ml-auto rounded bg-ok/15 px-1.5 py-0.5 font-medium text-ok">Tests 3/3</span>
              </div>
              <pre className="overflow-hidden p-3 font-mono text-[10.5px] leading-[18px]">
                <div className="text-fg-muted">{'{'}</div>
                {d.res.map(([k, v]) => <div key={k} className="truncate pl-3"><span className="text-info">{k}</span>: <span className="text-accent">{v}</span>,</div>)}
                <div className="text-fg-muted">{'}'}</div>
              </pre>
            </div>
          </div>
        </div>
      </div>
    </Window>
  );
}
