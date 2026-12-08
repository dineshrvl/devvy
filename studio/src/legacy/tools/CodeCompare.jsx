import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import Editor from '@monaco-editor/react';
import { toast } from 'sonner';
import {
  Button, ConnectionsButton, Empty, Handle, Icon, IconButton, MissingVars, NotConnected, Note, PaneHead, Panel, PanelGroup, Segmented, Select, Switch, TextInput, Toolbar,
  CopyButton, DownloadButton, cn, editorOptions, formatBytes, readOnlyEditorOptions,
} from '@/kit';
import { CONNECTION_KEYS, resolveConnection, useConnections } from '@/lib/connections';
import { GIT_MODE_LABEL, GIT_MODE_NOTE, GIT_PROVIDERS_NOTE, GIT_PROVIDER_NAMES, LANGUAGES, detectLanguage, gitApi, gitProvider, listBranches, listFiles, readFile, repoSlug } from '@/data/codeCompare';
import VirtualList from '@/data/VirtualList';
import { SAVE_TYPES, saveOut, saveVerb } from '@/data/save';
import { ConfirmDialog, DocFileDraft, FileName, useDocFile } from '@/lib/docfile';

/**
 * Code Compare: a diff editor for two texts or files, and for two versions of a file read
 * from a Git repository (GitHub, GitLab or Bitbucket Cloud) saved in Connections. Git mode
 * compares one file at two refs, never whole branches.
 */

const SAVE_LIMIT = 300_000;
const FILE_LIMIT = 5_000_000;
const SAMPLE_LEFT = `function total(items) {\n  let sum = 0;\n  for (const item of items) {\n    sum += item.price * item.qty;\n  }\n  return sum;\n}\n\nmodule.exports = { total };\n`;
const SAMPLE_RIGHT = `function total(items, taxRate = 0) {\n  let sum = 0;\n  for (const item of items) {\n    if (item.qty <= 0) continue;\n    sum += item.price * item.qty;\n  }\n  return Math.round(sum * (1 + taxRate) * 100) / 100;\n}\n\nmodule.exports = { total };\n`;
const ANY_FILE = [];
const PROVIDER_NAME = GIT_PROVIDER_NAMES;

const repoId = (r, i) => String(r.id ?? r.name ?? i);

function RefPicker({ label, value, onChange, branches }) {
  const known = branches.includes(value);
  return (
    <label className="flex items-center gap-1.5 text-xs text-fg-muted">
      <span className="whitespace-nowrap">{label}</span>
      {branches.length > 0 && (
        <Select className="w-40" value={known ? value : '__other'} onChange={(v) => { if (v !== '__other') onChange(v); }}
          choices={[...branches.map((b) => ({ value: b, label: b })), { value: '__other', label: 'Tag or commit...' }]} />
      )}
      <TextInput value={value} onChange={(e) => onChange(e.target.value)} placeholder="branch, tag or commit SHA" className="w-44 font-mono" />
    </label>
  );
}

function CodeCompare({ tab, setTabs, editorTheme = 'devvy-dark' }) {
  const saved = tab.data || {};
  const [mode, setMode] = useState(saved.mode === 'git' ? 'git' : 'text');
  const [left, setLeft] = useState(saved.left ?? saved.leftContent ?? '');
  const [right, setRight] = useState(saved.right ?? saved.rightContent ?? '');
  const [leftName, setLeftName] = useState(saved.leftName || '');
  const [rightName, setRightName] = useState(saved.rightName || '');
  const [language, setLanguage] = useState(saved.language || 'auto');
  const [sideBySide, setSideBySide] = useState(saved.sideBySide !== false);
  const [ignoreSpace, setIgnoreSpace] = useState(!!saved.ignoreSpace);
  const [wrap, setWrap] = useState(!!saved.wrap);
  const [stats, setStats] = useState(null);
  const [patch, setPatch] = useState(null);
  const [dropSide, setDropSide] = useState('');

  // Git
  const [repos] = useConnections(CONNECTION_KEYS.git, []);
  const repoList = Array.isArray(repos) ? repos : [];
  const [repoKey, setRepoKey] = useState(saved.repo || '');
  const [leftRef, setLeftRef] = useState(saved.leftRef || '');
  const [rightRef, setRightRef] = useState(saved.rightRef || '');
  const [branches, setBranches] = useState([]);
  const [files, setFiles] = useState({ items: [], truncated: false, ref: '' });
  const [path, setPath] = useState(saved.path || '');
  const [filter, setFilter] = useState('');
  const [gitBusy, setGitBusy] = useState('');
  const [gitError, setGitError] = useState('');
  const [missing, setMissing] = useState([]);

  const editor = useRef(null);
  // Each side is a document with its own file: Open, Save back, Save As, and a restorable draft.
  const [focused, setFocused] = useState('right');
  // A name to give the next load of a side that does not come from a file (Git, sample).
  const forcedName = useRef({});
  const nameFor = (side, name, fallback) => {
    const forced = forcedName.current[side];
    forcedName.current[side] = undefined;
    return forced !== undefined ? forced : name === fallback ? '' : name;
  };
  const leftDoc = useDocFile({ tabId: tab.tabId, kind: 'code-left', value: left, types: ANY_FILE, suggestedName: leftName || 'left.txt', pristine: SAMPLE_LEFT, maxBytes: FILE_LIMIT,
    shortcut: focused === 'left', onLoad: (text, name) => { setLeft(text); setLeftName(nameFor('left', name, 'left.txt')); setPatch(null); } });
  const rightDoc = useDocFile({ tabId: tab.tabId, kind: 'code-right', value: right, types: ANY_FILE, suggestedName: rightName || 'right.txt', pristine: SAMPLE_RIGHT, maxBytes: FILE_LIMIT,
    shortcut: focused === 'right', onLoad: (text, name) => { setRight(text); setRightName(nameFor('right', name, 'right.txt')); setPatch(null); } });
  const docs = { left: leftDoc, right: rightDoc };
  /** Put text that is not from a file on a side: the side lets go of its file (asking first if it has unsaved changes). */
  const loadInto = (side, text, name) => { forcedName.current[side] = name; docs[side].reset(text); };

  useEffect(() => {
    const t = setTimeout(() => {
      const small = left.length + right.length <= SAVE_LIMIT;
      setTabs((prev) => prev.map((x) => (x.tabId === tab.tabId
        ? { ...x, data: { ...x.data, mode, left: small ? left : '', right: small ? right : '', leftName, rightName, language, sideBySide, ignoreSpace, wrap, repo: repoKey, leftRef, rightRef, path } }
        : x)));
    }, 500);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, left, right, leftName, rightName, language, sideBySide, ignoreSpace, wrap, repoKey, leftRef, rightRef, path]);

  const detected = useMemo(() => {
    const a = detectLanguage(rightName || leftName, right || left);
    return a === 'plaintext' ? detectLanguage(leftName, left) : a;
  }, [leftName, rightName, left.slice(0, 4000), right.slice(0, 4000)]); // eslint-disable-line react-hooks/exhaustive-deps
  const lang = language === 'auto' ? detected : language;
  const languageChoices = useMemo(() => [{ value: 'auto', label: `Auto (${LANGUAGES.find((l) => l.value === detected)?.label || detected})` }, ...LANGUAGES], [detected]);

  const readStats = useCallback(() => {
    const changes = editor.current?.getLineChanges?.();
    if (!changes) { setStats(null); return; }
    let added = 0, removed = 0;
    for (const c of changes) {
      if (c.originalEndLineNumber >= c.originalStartLineNumber && c.originalEndLineNumber > 0) removed += c.originalEndLineNumber - c.originalStartLineNumber + 1;
      if (c.modifiedEndLineNumber >= c.modifiedStartLineNumber && c.modifiedEndLineNumber > 0) added += c.modifiedEndLineNumber - c.modifiedStartLineNumber + 1;
    }
    setStats({ changes: changes.length, added, removed });
  }, []);

  const onMount = useCallback((ed) => {
    editor.current = ed;
    ed.onDidUpdateDiff?.(readStats);
    ed.getOriginalEditor().onDidChangeModelContent(() => setLeft(ed.getOriginalEditor().getValue()));
    ed.getModifiedEditor().onDidChangeModelContent(() => setRight(ed.getModifiedEditor().getValue()));
    ed.getOriginalEditor().onDidFocusEditorText(() => setFocused('left'));
    ed.getModifiedEditor().onDidFocusEditorText(() => setFocused('right'));
  }, [readStats]);

  const dropFile = useCallback((side, file) => {
    if (!file) return;
    if (file.size > FILE_LIMIT) { toast.error(`${file.name} is ${formatBytes(file.size)}. Files over ${formatBytes(FILE_LIMIT)} are not opened here.`); return; }
    setFocused(side); forcedName.current[side] = undefined;
    docs[side].openDropped(file).catch((e) => toast.error(`Could not read ${file.name}: ${e.message}`));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leftDoc.openDropped, rightDoc.openDropped]);

  const swap = () => { setLeft(right); setRight(left); setLeftName(rightName); setRightName(leftName); if (mode === 'git') { setLeftRef(rightRef); setRightRef(leftRef); } setPatch(null); };
  const clear = () => { loadInto('left', '', ''); loadInto('right', '', ''); };
  const go = (dir) => { const ed = editor.current; if (ed?.goToDiff) ed.goToDiff(dir); };

  const buildPatch = useCallback(async () => {
    const { createTwoFilesPatch } = await import('diff');
    const a = leftName || 'left', b = rightName || 'right';
    const text = createTwoFilesPatch(`a/${a}`, `b/${b}`, left, right, mode === 'git' ? leftRef : '', mode === 'git' ? rightRef : '', { context: 3, ignoreWhitespace: ignoreSpace });
    setPatch(text);
  }, [left, right, leftName, rightName, leftRef, rightRef, mode, ignoreSpace]);
  useEffect(() => { if (patch !== null) setPatch(null); }, [left, right, ignoreSpace]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- Git ------------------------------------------------------------------------------- */
  const repoRaw = repoList.find((r, i) => repoId(r, i) === repoKey) || null;
  useEffect(() => { if (mode === 'git' && !repoRaw && repoList.length) setRepoKey(repoId(repoList[0], 0)); }, [mode, repoRaw, repoList]);

  const resolved = useCallback(() => {
    if (!repoRaw) throw new Error('Choose a repository.');
    const r = resolveConnection(repoRaw);
    setMissing(r.missing);
    if (r.missing.length) throw new Error(`Variables not defined: ${r.missing.join(', ')}`);
    return r.value;
  }, [repoRaw]);

  const loadBranches = useCallback(async () => {
    setGitError(''); setGitBusy('Listing branches');
    try {
      const { items } = await listBranches(resolved());
      setBranches(items);
      const main = items.find((b) => b === 'main') || items.find((b) => b === 'master') || items[0] || '';
      setLeftRef((v) => v || main); setRightRef((v) => v || main);
    } catch (e) { setBranches([]); setGitError(e.message); }
    finally { setGitBusy(''); }
  }, [resolved]);
  useEffect(() => { if (mode === 'git' && repoRaw) { setBranches([]); setFiles({ items: [], truncated: false, ref: '' }); void loadBranches(); } }, [mode, repoKey, !!repoRaw]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadFiles = useCallback(async () => {
    const ref = rightRef || leftRef;
    if (!ref) { setGitError('Enter a branch, tag or commit first.'); return; }
    setGitError(''); setGitBusy('Listing files');
    try { const r = await listFiles(resolved(), ref); setFiles({ items: r.items.sort(), truncated: r.truncated, ref }); }
    catch (e) { setGitError(e.message); }
    finally { setGitBusy(''); }
  }, [resolved, leftRef, rightRef]);

  const loadPair = useCallback(async (p = path) => {
    if (!p.trim() || !leftRef || !rightRef) { setGitError('Enter a file path and a ref for both sides.'); return; }
    setGitError(''); setGitBusy('Reading the file');
    try {
      const repo = resolved();
      const one = async (ref) => { try { return await readFile(repo, ref, p.trim()); } catch (e) { if (/\(404\)/.test(e.message)) return null; throw e; } };
      const [a, b] = await Promise.all([one(leftRef), one(rightRef)]);
      if (a === null && b === null) throw new Error(`${p} was not found at ${leftRef} or at ${rightRef}.`);
      loadInto('left', a ?? '', p.trim()); loadInto('right', b ?? '', p.trim());
      if (a === null) toast.message(`${p} does not exist at ${leftRef}: shown as added.`);
      if (b === null) toast.message(`${p} does not exist at ${rightRef}: shown as removed.`);
    } catch (e) { setGitError(e.message); }
    finally { setGitBusy(''); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolved, path, leftRef, rightRef, leftDoc.reset, rightDoc.reset]);

  const shownFiles = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? files.items.filter((f) => f.toLowerCase().includes(q)) : files.items;
  }, [files, filter]);

  let repoLabel = '';
  if (repoRaw) { try { const s = repoSlug(repoRaw); repoLabel = `${PROVIDER_NAME[gitProvider(repoRaw)]} · ${s.owner}/${s.name}`; } catch { repoLabel = ''; } }

  const diffOptions = {
    ...editorOptions, wordWrap: wrap ? 'on' : 'off', diffWordWrap: wrap ? 'on' : 'off', renderSideBySide: sideBySide, useInlineViewWhenSpaceIsLimited: false,
    ignoreTrimWhitespace: ignoreSpace, originalEditable: true, readOnly: false, renderOverviewRuler: true, overviewRulerLanes: 2, hideUnchangedRegions: { enabled: false },
  };
  const isEmpty = !left && !right;

  const diffPane = (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex h-8 shrink-0 items-stretch border-b border-line bg-panel text-xs">
        {[['left', left], ['right', right]].map(([side, text], i) => {
          const doc = docs[side];
          const gitRef = mode === 'git' ? (side === 'left' ? leftRef : rightRef) : '';
          return (
            <div key={side} data-side={side} onMouseDown={() => setFocused(side)}
              className={cn('flex min-w-0 flex-1 items-center gap-1.5 px-3', i === 0 && sideBySide && 'border-r border-line', !sideBySide && i === 1 && 'border-l border-line')}>
              <span className={cn('eyebrow shrink-0', focused === side && 'text-accent')} title={focused === side ? 'Ctrl/Cmd+S saves this side' : undefined}>{side === 'left' ? 'Original' : 'Changed'}</span>
              <FileName name={doc.name} dirty={doc.dirty} path={doc.ref?.path} className="flex-1 font-mono text-2xs text-fg-muted" />
              {gitRef && <span className="shrink-0 rounded border border-line bg-raised px-1 font-mono text-2xs text-fg-subtle">{gitRef}</span>}
              <IconButton label={`Open a file on the ${side}`} icon="FolderOpen" onClick={() => { setFocused(side); forcedName.current[side] = undefined; void doc.open(); }} />
              <IconButton label={doc.saveLabel === 'Save' ? `Save the ${side} side to its file` : `Download the ${side} side`} icon={doc.saveLabel === 'Save' ? 'Save' : 'Download'}
                keys={focused === side ? 'Ctrl/Cmd+S' : undefined} disabled={!text} onClick={() => { void doc.save(); }} />
              {doc.saveLabel === 'Save' && <IconButton label={`Save the ${side} side as a new file`} icon="SaveAll" disabled={!text} onClick={() => { void doc.saveAs(); }} />}
              <CopyButton text={() => text} disabled={!text} label={`Copy the ${side} side`} />
              <ConfirmDialog open={!!doc.confirm} title={doc.confirm?.title ?? ''} onConfirm={() => doc.confirm?.proceed()} onCancel={() => doc.confirm?.cancel()} />
            </div>
          );
        })}
      </div>
      <div className="relative min-h-0 flex-1"
        onDragOver={(e) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setDropSide(e.clientX - r.left < r.width / 2 ? 'left' : 'right'); }}
        onDragLeave={() => setDropSide('')}
        onDrop={(e) => { e.preventDefault(); const fs = [...(e.dataTransfer.files || [])]; const side = dropSide || 'left'; setDropSide('');
          if (fs.length >= 2) { dropFile('left', fs[0]); dropFile('right', fs[1]); } else if (fs[0]) dropFile(side, fs[0]); }}>
        <DiffEditor original={left} modified={right} language={lang} theme={editorTheme} options={diffOptions} onMount={onMount}
          keepCurrentOriginalModel keepCurrentModifiedModel loading={<div className="h-full w-full bg-panel" />} />
        {isEmpty && (
          <div className="pointer-events-none absolute inset-x-0 bottom-6 flex justify-center">
            <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-line bg-raised px-3 py-1.5 text-xs text-fg-muted shadow-pop">
              Type or paste on both sides, or drop one or two files.
              <Button onClick={() => { loadInto('left', SAMPLE_LEFT, 'total.js'); loadInto('right', SAMPLE_RIGHT, 'total.js'); }}>Sample</Button>
            </div>
          </div>
        )}
        {dropSide && <div className={cn('pointer-events-none absolute inset-y-0 w-1/2 border-2 border-dashed border-accent bg-accent/10', dropSide === 'left' ? 'left-0' : 'right-0')} />}
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas">
      <Toolbar right={<>
        {stats && !isEmpty && (
          <span className="mr-1 flex items-center gap-2 text-xs">
            {stats.changes === 0 ? <span className="text-ok">Identical{ignoreSpace ? ' (ignoring whitespace)' : ''}</span> : <>
              <span className="text-fg-muted">{stats.changes} {stats.changes === 1 ? 'change' : 'changes'}</span>
              <span className="text-ok">+{stats.added}</span><span className="text-danger">-{stats.removed}</span>
            </>}
          </span>
        )}
        <IconButton label="Previous change" icon="ChevronUp" keys="Shift+F7" disabled={!stats?.changes} onClick={() => go('previous')} />
        <IconButton label="Next change" icon="ChevronDown" keys="F7" disabled={!stats?.changes} onClick={() => go('next')} />
        <IconButton label="Swap sides" icon="ArrowLeftRight" onClick={swap} />
        <IconButton label="Clear both sides" icon="Eraser" disabled={isEmpty} onClick={clear} />
        <Button onClick={buildPatch} disabled={isEmpty}><Icon name="FileDiff" size={13} />Unified diff</Button>
      </>}>
        <Segmented value={mode} onChange={setMode} items={[{ value: 'text', label: 'Text or files' }, { value: 'git', label: GIT_MODE_LABEL }]} />
        <Select className="w-44" value={language} onChange={setLanguage} choices={languageChoices} />
        <Segmented value={sideBySide ? 'split' : 'inline'} onChange={(v) => setSideBySide(v === 'split')} items={[{ value: 'split', label: 'Side by side' }, { value: 'inline', label: 'Inline' }]} />
        <label className="flex items-center gap-1.5 text-xs text-fg-muted" title="Ignore leading and trailing whitespace changes"><Switch checked={ignoreSpace} onChange={setIgnoreSpace} />Ignore whitespace</label>
        <label className="flex items-center gap-1.5 text-xs text-fg-muted"><Switch checked={wrap} onChange={setWrap} />Wrap</label>
      </Toolbar>

      <DocFileDraft doc={leftDoc} />
      <DocFileDraft doc={rightDoc} />
      {mode === 'git' && repoList.length > 0 && (
        <div className="shrink-0 space-y-1.5 border-b border-line bg-panel px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-fg-muted">Repository
              <Select className="w-56" value={repoKey || repoId(repoList[0], 0)} onChange={(v) => { setRepoKey(v); setLeftRef(''); setRightRef(''); }}
                choices={repoList.map((r, i) => ({ value: repoId(r, i), label: r.name || repoId(r, i) }))} /></label>
            {repoLabel && <span className="text-2xs text-fg-subtle">{repoLabel}</span>}
            <RefPicker label="Original" value={leftRef} onChange={setLeftRef} branches={branches} />
            <RefPicker label="Changed" value={rightRef} onChange={setRightRef} branches={branches} />
            <IconButton label="Reload branches" icon="RefreshCw" onClick={loadBranches} disabled={!!gitBusy} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-fg-muted">File
              <TextInput value={path} onChange={(e) => setPath(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') loadPair(); }} placeholder="src/index.js" className="min-w-40 flex-1 font-mono" /></label>
            <Button variant="primary" onClick={() => loadPair()} disabled={!!gitBusy || !path.trim()}><Icon name="GitCompareArrows" size={13} />Compare</Button>
            <Button onClick={loadFiles} disabled={!!gitBusy}><Icon name="FolderTree" size={13} />Browse files</Button>
            {gitBusy && <span className="flex items-center gap-1.5 text-xs text-fg-muted"><Icon name="LoaderCircle" size={13} className="animate-spin" />{gitBusy}</span>}
          </div>
          <div className="text-2xs text-fg-subtle">{GIT_MODE_NOTE}</div>
          {gitError && <Note tone="danger">{gitError}</Note>}
          <MissingVars names={missing} />
        </div>
      )}

      <div className="min-h-0 flex-1">
        {mode === 'git' && repoList.length === 0 ? (
          <NotConnected icon="GitBranch" title="No Git repository is set up" action={<><ConnectionsButton /><Button onClick={() => setMode('text')}>Compare text instead</Button></>}
            steps={[
              <>Open <b>Connections</b>, choose <b>Git Repositories</b> and add one.</>,
              <>Name: the repository name. Owner: the user, organisation or group. API URL: <code className="font-mono">https://api.github.com</code>, <code className="font-mono">https://gitlab.com/api/v4</code> or <code className="font-mono">https://api.bitbucket.org/2.0</code> (or your own server).</>,
              <>Token: a read-only access token, or a variable such as <code className="font-mono">{'{{github_token}}'}</code>. Public repositories work without one.</>,
            ]}>
            Code Compare reads branches and files straight from the hosting service's API. {GIT_MODE_NOTE} {GIT_PROVIDERS_NOTE}
          </NotConnected>
        ) : (
          <PanelGroup direction="vertical">
            <Panel id="diff" order={1} minSize={20}>
              {mode === 'git' && files.items.length > 0 ? (
                <PanelGroup direction="horizontal">
                  <Panel defaultSize={24} minSize={12}>
                    <div className="flex h-full min-h-0 flex-col bg-panel">
                      <PaneHead title="Files" right={<IconButton label="Close the file list" icon="X" onClick={() => setFiles({ items: [], truncated: false, ref: '' })} />}>
                        <span className="truncate text-2xs text-fg-subtle">{shownFiles.length.toLocaleString()} at {files.ref}</span>
                      </PaneHead>
                      <div className="shrink-0 border-b border-line p-1.5"><TextInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by path" /></div>
                      {files.truncated && <div className="shrink-0 border-b border-line p-1.5"><Note tone="warn">The list is incomplete: the repository has more files than the service returns at once. Type the path instead.</Note></div>}
                      <div className="min-h-0 flex-1">
                        <VirtualList count={shownFiles.length} rowHeight={24} render={(i) => {
                          const f = shownFiles[i];
                          const cut = f.lastIndexOf('/');
                          return (
                            <button type="button" title={f} onClick={() => { setPath(f); loadPair(f); }}
                              className={cn('flex h-full w-full items-center gap-1 px-2 text-left font-mono text-2xs hover:bg-hover', f === path ? 'bg-accent/10 text-accent' : 'text-fg-muted')}>
                              <span className="truncate"><span className="text-fg-subtle">{cut >= 0 ? f.slice(0, cut + 1) : ''}</span><span className={f === path ? '' : 'text-fg'}>{cut >= 0 ? f.slice(cut + 1) : f}</span></span>
                            </button>
                          );
                        }} />
                      </div>
                    </div>
                  </Panel>
                  <Handle />
                  <Panel minSize={30}>{diffPane}</Panel>
                </PanelGroup>
              ) : diffPane}
            </Panel>
            {patch !== null && <Handle vertical />}
            {patch !== null && (
              <Panel id="patch" order={2} defaultSize={32} minSize={10}>
                <div className="flex h-full min-h-0 flex-col bg-panel">
                  <PaneHead title="Unified diff" right={<>
                    <CopyButton text={() => patch} />
                    <IconButton label={saveVerb()} icon="Download" onClick={() => saveOut(`${(rightName || leftName || 'changes').split('/').pop()}.patch`, patch, SAVE_TYPES.patch)} />
                    <IconButton label="Close" icon="X" onClick={() => setPatch(null)} />
                  </>}>
                    <span className="text-2xs text-fg-subtle">3 lines of context. Works with git apply and patch.</span>
                  </PaneHead>
                  <div className="min-h-0 flex-1">
                    <Editor value={patch} language="plaintext" theme={editorTheme} options={{ ...readOnlyEditorOptions, wordWrap: 'off' }} loading={<div className="h-full w-full bg-panel" />} />
                  </div>
                </div>
              </Panel>
            )}
          </PanelGroup>
        )}
      </div>
    </div>
  );
}

export default CodeCompare;
