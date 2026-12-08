import { describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import inspector from './office-inspector';
import { asFile, run } from './_testkit';
import { FileDrop } from '~/workbench/FileDrop';
import { RED_PNG } from './_testkit';

const NOT_OFFICE = /^This is not a Word, Excel or PowerPoint file\./;

describe('office inspector with a file that is not an Office file', () => {
  it('says so plainly when the file only has an Office name', async () => {
    await expect(run(inspector, 'office-file-inspector', { file: [asFile(RED_PNG, 'photo.docx')] })).rejects.toThrow(NOT_OFFICE);
  });

  it('says so on the drop area instead of leaving it empty', () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const mode = inspector.modes![0];
    const spec = mode.inputs![0] as Extract<NonNullable<typeof mode.inputs>[number], { kind: 'file' }>;
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement(Tooltip.Provider, null, createElement(FileDrop, { spec, tool: inspector, mode, files: [], onFiles: () => {}, active: true }))));
    const ev = new Event('drop', { bubbles: true }) as Event & { dataTransfer?: unknown };
    ev.dataTransfer = { files: [new File([RED_PNG], 'photo.png', { type: 'image/png' })] };
    act(() => { host.firstElementChild!.dispatchEvent(ev); });
    expect(host.textContent).toMatch(/This is not a Word, Excel or PowerPoint file\./);
    expect(host.textContent).not.toContain('wrong type');
    act(() => root.unmount()); host.remove();
  });
});
