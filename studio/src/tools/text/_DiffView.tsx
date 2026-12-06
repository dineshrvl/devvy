import { Suspense, useMemo, useState } from 'react';
import { Panel, PanelGroup } from 'react-resizable-panels';
import type { ToolViewProps } from '~/core/types';
import { Button, Empty, Icon, IconButton, Segmented, Switch } from '~/components/ui';
import { Handle, PaneHead } from '~/workbench/Workbench';
import { copyText, downloadText } from '~/lib/util';
import { CodeDiff, CodeEditor, FileButton, readClipboard, useDebounced, usePersisted } from './_kit';
import { diffStats, unifiedDiff, wordChanges } from './_diff';

const SAMPLES = {
  text: ['The quick brown fox\njumps over the lazy dog.\nIt was a sunny day.\nThe end.\n', 'The quick red fox\njumps over the lazy dog.\nIt was a rainy day.\nNobody minded.\nThe end.\n'],
  markdown: ['# Release notes\n\n## Added\n- Dark theme\n- Export to PDF\n\n## Fixed\n- Crash on start\n', '# Release notes\n\n## Added\n- Dark theme\n- Export to **PDF** and HTML\n- Keyboard shortcuts\n\n## Fixed\n- Crash on start\n- Slow search\n'],
};

export default function DiffView({ entry }: ToolViewProps) {
  const isMd = entry === 'markdown-diff';
  const ns = `devvy:text-diff:${isMd ? 'md' : 'text'}`;
  const [a, setA] = usePersisted(`${ns}:a`, '');
  const [b, setB] = usePersisted(`${ns}:b`, '');
  const [layout, setLayout] = usePersisted<'split' | 'inline' | 'patch'>('devvy:text-diff:layout', 'split');
  const [ignoreCase, setIgnoreCase] = usePersisted('devvy:text-diff:case', false);
  const [ignoreWs, setIgnoreWs] = usePersisted('devvy:text-diff:ws', false);
  const [showInputs, setShowInputs] = useState(true);
  const language = isMd ? 'markdown' : 'plaintext';

  const da = useDebounced(a, 200), db = useDebounced(b, 200);
  const opts = { ignoreCase, ignoreWhitespace: ignoreWs };
  const stats = useMemo(() => diffStats(da, db, opts), [da, db, ignoreCase, ignoreWs]); // eslint-disable-line react-hooks/exhaustive-deps
  const words = useMemo(() => (da.length + db.length < 400_000 ? wordChanges(da, db) : null), [da, db]);
  const patch = useMemo(() => unifiedDiff(da, db, { ...opts, nameA: isMd ? 'original.md' : 'original.txt', nameB: isMd ? 'changed.md' : 'changed.txt' }), [da, db, ignoreCase, ignoreWs, isMd]); // eslint-disable-line react-hooks/exhaustive-deps
  const empty = !a && !b;
  const sample = () => { const s = SAMPLES[isMd ? 'markdown' : 'text']; setA(s[0]); setB(s[1]); };

  const side = (title: string, value: string, set: (v: string) => void) => (
    <div className="flex h-full min-h-0 flex-col">
      <PaneHead title={title} right={<>
        <IconButton label="Paste from clipboard" icon="ClipboardPaste" onClick={async () => { const t = await readClipboard(); if (t !== null) set(t); }} />
        <FileButton onFile={async (f) => set(await f.text())} />
        <IconButton label="Clear" icon="X" disabled={!value} onClick={() => set('')} />
      </>}>
        <span className="font-mono text-2xs text-fg-subtle">{value ? `${value.replace(/\n$/, '').split('\n').length.toLocaleString()} lines` : ''}</span>
      </PaneHead>
      <div className="min-h-0 flex-1" onDragOver={(e) => e.preventDefault()}
        onDrop={async (e) => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); set(await f.text()); } }}>
        <Suspense fallback={null}><CodeEditor value={value} onChange={set} language={language} placeholder="Paste or type here, or drop a file" /></Suspense>
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-panel px-3 py-1.5">
        <Segmented value={layout} onChange={setLayout} items={[{ value: 'split', label: 'Side by side' }, { value: 'inline', label: 'Inline' }, { value: 'patch', label: 'Unified diff' }]} />
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-muted"><Switch checked={ignoreCase} onChange={setIgnoreCase} />Ignore case</label>
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-muted" title="Applies to the counts and the unified diff"><Switch checked={ignoreWs} onChange={setIgnoreWs} />Ignore spacing</label>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" onClick={sample}><Icon name="FlaskConical" size={13} />Sample</Button>
          <Button variant="ghost" onClick={() => { setA(b); setB(a); }} disabled={empty}><Icon name="ArrowLeftRight" size={13} />Swap</Button>
          <Button variant="ghost" onClick={() => setShowInputs(!showInputs)}><Icon name={showInputs ? 'PanelTopClose' : 'PanelTopOpen'} size={13} />{showInputs ? 'Hide inputs' : 'Show inputs'}</Button>
          <Button onClick={() => copyText(patch, 'Unified diff copied')} disabled={empty || stats.identical}><Icon name="Copy" size={13} />Copy diff</Button>
          <Button onClick={() => downloadText(patch, 'changes.patch')} disabled={empty || stats.identical}><Icon name="Download" size={13} />.patch</Button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <PanelGroup direction="vertical" autoSaveId="text-diff-v">
          {showInputs && (<>
            <Panel id="inputs" order={1} defaultSize={42} minSize={15}>
              <PanelGroup direction="horizontal" autoSaveId="text-diff-h">
                <Panel defaultSize={50} minSize={15}>{side('Original', a, setA)}</Panel>
                <Handle />
                <Panel defaultSize={50} minSize={15}>{side('Changed', b, setB)}</Panel>
              </PanelGroup>
            </Panel>
            <Handle vertical />
          </>)}
          <Panel id="result" order={2} defaultSize={58} minSize={15}>
            <div className="flex h-full min-h-0 flex-col">
              <PaneHead title="Differences">
                {!empty && (stats.identical
                  ? <span className="text-2xs text-fg-muted">The two texts are the same{ignoreCase || ignoreWs ? ' with the current settings' : ''}.</span>
                  : <span className="flex items-center gap-3 font-mono text-2xs">
                      <span className="text-accent">+{stats.added.toLocaleString()} lines</span>
                      <span className="text-danger">-{stats.removed.toLocaleString()} lines</span>
                      {words && <span className="text-fg-subtle">{words.added.toLocaleString()} words added, {words.removed.toLocaleString()} removed</span>}
                      <span className="text-fg-subtle">{Math.round(stats.similarity * 100)}% alike</span>
                    </span>)}
              </PaneHead>
              <div className="min-h-0 flex-1">
                {empty ? <Empty icon="Diff" title="Nothing to compare yet" hint="Put the first version on the left and the second on the right."><Button className="mt-1" onClick={sample}>Load a sample</Button></Empty>
                  : <Suspense fallback={null}>
                      {layout === 'patch'
                        ? <CodeEditor value={stats.identical ? 'No differences.' : patch} language="diff" readOnly />
                        : <CodeDiff original={a} modified={b} language={language} sideBySide={layout === 'split'} />}
                    </Suspense>}
              </div>
            </div>
          </Panel>
        </PanelGroup>
      </div>
    </div>
  );
}
