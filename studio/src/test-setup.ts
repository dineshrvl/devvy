import { Blob as NodeBlob } from 'node:buffer';

// Node 25 ships a half-working global localStorage that shadows jsdom's. Use a plain in-memory one in tests.
class MemoryStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
}
Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true, writable: true });

// jsdom brings its own Blob and File, while fetch, Request and Response stay Node's (undici), as Vitest
// copies them in. In a browser these are one family; here they are two, and they do not mix:
// - jsdom's Blob has no stream(), which undici calls when a Blob is a Response body ("object.stream is not a function");
// - undici's blob() returns a Node Blob, which jsdom's Blob constructor does not recognise as a part and stores as
//   the 13 characters "[object Blob]" (zip.js builds every archive through `new Blob([await response.blob()])`).
// Bridge them here, so code under test sees one Blob, as it would in a browser.
// The patches on undici's classes outlive one test file when a worker is reused, so they read the
// current file's Blob from globalThis at call time instead of keeping the first window's.
const isForeignBlob = (v: unknown): v is Blob => v instanceof globalThis.Blob && !(v instanceof NodeBlob);
if (globalThis.Blob !== NodeBlob && typeof globalThis.Blob.prototype.stream !== 'function') {
  Object.defineProperty(globalThis.Blob.prototype, 'stream', {
    configurable: true, writable: true,
    value(this: Blob): ReadableStream<Uint8Array> {
      const blob = this;
      return new ReadableStream<Uint8Array>({
        async start(c) { const b = new Uint8Array(await blob.arrayBuffer()); if (b.length) c.enqueue(b); c.close(); },
      });
    },
  });
}

const patched = Symbol.for('studio.test.blobBridge');
// undici's blob() gives a Node Blob; hand back one of the test window's Blobs.
const owner = (o: object | undefined) => { while (o && !Object.prototype.hasOwnProperty.call(o, 'blob')) o = Object.getPrototypeOf(o); return o; };
for (const proto of [owner(globalThis.Response?.prototype), owner(globalThis.Request?.prototype)]) {
  if (!proto || (proto as any)[patched]) continue;
  const blob = (proto as any).blob as () => Promise<Blob>;
  Object.defineProperty(proto, 'blob', {
    configurable: true, writable: true,
    value: async function (this: Body) {
      const b = await blob.call(this);
      return globalThis.Blob === NodeBlob ? b : new globalThis.Blob([await b.arrayBuffer()], { type: b.type });
    },
  });
  Object.defineProperty(proto, patched, { value: true });
}

// A jsdom Blob given to `new Response()` is sent as a stream of its bytes, with its type as Content-Type, as in a browser.
if (globalThis.Response && !(globalThis.Response as any)[patched]) {
  const NodeResponse = globalThis.Response;
  class Response extends NodeResponse {
    constructor(body?: BodyInit | null, init?: ResponseInit) {
      if (isForeignBlob(body)) {
        const headers = new Headers(init?.headers);
        if (body.type && !headers.has('content-type')) headers.set('content-type', body.type);
        super(body.stream(), { ...init, headers });
      } else super(body, init);
    }
    static [Symbol.hasInstance](v: unknown) { return v instanceof NodeResponse; }
  }
  Object.defineProperty(Response, patched, { value: true });
  globalThis.Response = Response as typeof NodeResponse;
}
