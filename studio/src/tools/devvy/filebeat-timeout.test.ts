import { describe, expect, it } from 'vitest';
import { Elastic } from '@/observe/elastic';
import { explain } from '@/observe/transport';

describe('Filebeat Viewer search timeout', () => {
  it('waits 30 seconds like the other DevOps tools and says the server did not answer', async () => {
    let sent: any = null;
    const fetch = async (_url: string, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ detail: 'The server did not answer within 30 seconds.' }), { status: 504, statusText: 'Gateway Timeout' });
    };
    const es = new Elastic('http://es.local:9200', '', { fetch, backendUrl: 'http://backend', mode: 'backend' });
    const err = await es.search('filebeat-*', { query: '', from: 'now-15m', to: 'now', size: 50 } as any).catch((e) => e);
    expect(sent.timeout).toBe(30);
    expect(explain(err, 'Elasticsearch').title).toBe('Elasticsearch did not answer in time');
  });
});
