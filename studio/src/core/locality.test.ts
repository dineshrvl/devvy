import { describe, expect, it } from 'vitest';
import { allTools } from './registry';
import type { HelpDoc, Mode, Tool } from './types';
import { LOCALITY_TEXT, localityOf, mayUseBackend, type Locality } from './locality';

const desktop = { hosted: false, paired: false };
const web = { hosted: true, paired: false };
const paired = { hosted: true, paired: true };
const tool = (p: Partial<Tool>): Tool => ({ id: 't', name: 'T', description: 'd', category: 'text', ...p });
const mode = (p: Partial<Mode>): Mode => ({ id: 'm', name: 'M', run: () => ({ kind: 'code', value: '' }), ...p });

describe('locality', () => {
  it('follows the mode data and where the app runs', () => {
    const device = tool({});
    const optional = mode({ usesBackendWhenAvailable: true });
    const heavy = mode({ runsOn: 'backend' });
    expect(localityOf(device, mode({}), desktop)).toBe('device');
    expect(localityOf(device, mode({}), web)).toBe('device');
    expect(localityOf(device, optional, desktop)).toBe('device-or-engine');
    expect(localityOf(device, optional, web)).toBe('device-or-server');
    expect(localityOf(device, optional, paired)).toBe('device-or-engine');
    expect(localityOf(tool({ usesBackendWhenAvailable: true }), undefined, web)).toBe('device-or-server');
    // A screen's flag says some of its modes use the backend; each mode's own flag decides for that mode.
    expect(localityOf(tool({ usesBackendWhenAvailable: true }), mode({}), web)).toBe('device');
    expect(localityOf(device, heavy, desktop)).toBe('engine');
    expect(localityOf(device, heavy, web)).toBe('server');
    expect(localityOf(device, heavy, paired)).toBe('engine');
    expect(localityOf(tool({ id: 'docker-ui', needsBackend: true }), undefined, web)).toBe('desktop-only');
    expect(localityOf(tool({ id: 'docker-ui', needsBackend: true }), undefined, desktop)).toBe('engine');
  });

  it('says plainly when a file goes to Devvy\'s server and that it is not kept', () => {
    for (const l of ['server', 'device-or-server'] as Locality[]) {
      expect(LOCALITY_TEXT[l].leavesComputer).toBe(true);
      expect(LOCALITY_TEXT[l].sentence).toMatch(/Devvy's server/);
      expect(LOCALITY_TEXT[l].sentence).toMatch(/not kept/);
      expect(LOCALITY_TEXT[l].files).toMatch(/not kept/);
    }
    for (const l of ['device-or-engine', 'engine', 'device-or-server', 'server'] as Locality[]) {
      const all = `${LOCALITY_TEXT[l].sentence} ${LOCALITY_TEXT[l].files} ${LOCALITY_TEXT[l].status}`;
      expect(all).not.toMatch(/nothing (is )?uploaded|^Files stay on this device$/i);
    }
  });
});

/** A sentence that promises the input never leaves the device. */
const NO_UPLOAD = /nothing (is |gets )?(uploaded|sent)|(is|are) (never|not) uploaded|no upload|never leaves?|nothing (ever )?leaves (this|your)|stays? on this device|never sent/i;
/** Words that make such a promise conditional ("..., except ...", "without the backend ...") or say what does use the backend. */
const QUALIFIED = /^On this device:|\bexcept\b|\bunless\b|\buntil\b|\bonly\b|without (the|a|your) (Devvy )?(backend|engine)|(backend|engine) is (not running|off)|this device only|device only|offline|when (the|your) (Devvy )?(backend|engine)|choose|chosen|with (the|your) (Devvy )?(backend|engine)|(sent|sends|goes) to (the|your) (Devvy )?(backend|engine)|uses the (Devvy )?(backend|engine)|through the (Devvy )?backend|backend is running|by the (Devvy )?backend/i;

const sentences = (s?: string) => (s ?? '').split(/(?<=[.!?])\s+/).filter(Boolean);
const docText = (d?: HelpDoc) => [d?.summary, ...(d?.steps ?? []), ...(d?.notes ?? []), d?.example?.note];

describe('privacy text matches where each tool runs', () => {
  it('no screen or mode that can use the backend promises that nothing is uploaded', () => {
    const wrong: string[] = [];
    for (const t of allTools()) {
      const modes: (Mode | undefined)[] = t.modes?.length ? t.modes : [undefined];
      for (const m of modes) {
        if (!mayUseBackend(t, m)) continue;
        const texts = [t.description, ...docText(t.help), m?.description, ...docText(m?.help)];
        // One note (or summary, step, description) at a time: a promise is fine when the same note says when it does not hold.
        for (const note of texts) {
          if (!note || !NO_UPLOAD.test(note) || QUALIFIED.test(note)) continue;
          wrong.push(`${t.id}${m ? `/${m.id}` : ''}: ${sentences(note).find((x) => NO_UPLOAD.test(x))}`);
        }
      }
    }
    expect([...new Set(wrong)]).toEqual([]);
  });
});
