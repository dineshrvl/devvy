// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { htmlDecode } from './encoders';

describe('HTML decode without a page (workflow runs in Node)', () => {
  it('decodes numeric and common named entities, and leaves unknown names as written', () => {
    expect(htmlDecode('&lt;b&gt; &amp; &quot;x&quot; &#65;&#x42; &euro; &unknownthing;')).toBe('<b> & "x" AB € &unknownthing;');
  });
});
