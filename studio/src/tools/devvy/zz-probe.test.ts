import { beforeAll, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { evalFormulas, loadEngineForTests } from './_sheet-harness';
import { AUDIT, AUDIT_DATA, AUDIT_FUNCTIONS, auditPass } from './_sheet-audit';
beforeAll(() => { loadEngineForTests(); }, 60000);
it('probe', async () => {
  const res = await evalFormulas(AUDIT_DATA, AUDIT.map((x) => x.f));
  const bad: string[] = [];
  AUDIT.forEach((x, i) => { const v = res[i].v; const w = x.want; if (!auditPass(v, w)) bad.push(`${x.fn}\t${x.f}\twant ${JSON.stringify(typeof w === 'object' ? w.label : w)}\tgot ${JSON.stringify(v)} (${JSON.stringify(res[i].m)}) ${JSON.stringify(res[i].cell?.ct)}`); });
  writeFileSync('/private/tmp/claude-501/s/527362809885/scratchpad/probe.txt', `${AUDIT_FUNCTIONS.length} functions, ${AUDIT.length} cases, ${bad.length} failing\n${bad.join('\n')}`);
}, 60000);
