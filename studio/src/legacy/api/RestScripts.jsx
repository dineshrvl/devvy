import React, { useState } from 'react';
import Editor from '@monaco-editor/react';
import { Button, Icon, Segmented, Select, editorOptions } from '@/kit';
import { EXPECT_DOC, SCRIPT_SNIPPETS } from './rest-scripts';

const API = [
  ['pm.request', '.method  .url  .body  .headers.get(name) / .set(name, value) / .remove(name). A pre-request script may change them.'],
  ['pm.response', '.code (number)  .status (text)  .responseTime (ms)  .size  .headers.get(name)  .text()  .json()  .to.have.status(200)  .to.be.ok'],
  ['pm.environment', '.get(name)  .set(name, value)  .unset(name)  .has(name)  .toObject()'],
  ['pm.collectionVariables', 'The same five methods, for variables shared by every request of the collection.'],
  ['pm.variables', '.get(name) looks in the data row, the collection, then the environment. .set(name, value) lasts for this request (and the rest of a run). .replaceIn("{{name}}")'],
  ['pm.iterationData', '.get(name): the current row of the data file in a collection run.'],
  ['pm.test(name, fn)', 'A named test. It fails when fn throws; fn may be async.'],
  ['pm.expect(value)', EXPECT_DOC],
  ['pm.execution', '.setNextRequest("name") jumps to that request in a collection run; (null) ends the run. .skipRequest() in a pre-request script skips sending.'],
  ['console.log(...)', 'Shown in the Console tab of the response.'],
];

/** The Scripts tab: a pre-request and a post-response script, with snippets and the API at hand. */
export default function RestScripts({ pre, post, onChange, theme }) {
  const [which, setWhich] = useState(post && !pre ? 'post' : 'pre');
  const [help, setHelp] = useState(false);
  const event = which === 'pre' ? 'prerequest' : 'test';
  const value = which === 'pre' ? pre : post;
  const set = (v) => onChange(which === 'pre' ? { preScript: v } : { postScript: v });
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="scripts-panel">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <Segmented value={which} onChange={setWhich} items={[{ value: 'pre', label: `Before the request${pre?.trim() ? ' on' : ''}` }, { value: 'post', label: `After the response${post?.trim() ? ' on' : ''}` }]} />
        <Select value="" className="w-52" onChange={(v) => { const s = SCRIPT_SNIPPETS.find((x) => x.label === v); if (s) set(`${value && !value.endsWith('\n') ? `${value}\n` : value ?? ''}${s.code}`); }}
          choices={[{ value: '', label: 'Insert a snippet...' }, ...SCRIPT_SNIPPETS.filter((s) => s.event === event).map((s) => ({ value: s.label, label: s.label }))]} />
        <Button variant="ghost" className="ml-auto" onClick={() => setHelp((h) => !h)}><Icon name="BookOpen" size={13} />{help ? 'Hide the API' : 'Script API'}</Button>
      </div>
      {help && (
        <div className="scroll-thin max-h-[45%] shrink-0 overflow-auto border-b border-line bg-raised p-3 text-2xs text-fg-muted">
          <div className="mb-1.5 text-fg">Scripts are JavaScript. They run in a sandbox with no network access and no access to the app or the page, and are stopped after 5 seconds. <code className="font-mono">devvy</code> is another name for <code className="font-mono">pm</code>. Not available: pm.sendRequest, require, cookies.</div>
          {API.map(([name, doc]) => <div key={name} className="mb-1"><code className="font-mono text-accent">{name}</code> <span className="break-words">{doc}</span></div>)}
        </div>
      )}
      <div className="min-h-0 flex-1">
        <Editor language="javascript" theme={theme} value={value ?? ''} onChange={(v) => set(v ?? '')} loading={<div className="h-full w-full bg-panel" />} options={editorOptions} />
      </div>
      <div className="shrink-0 border-t border-line px-3 py-1 text-2xs text-fg-subtle">
        {which === 'pre' ? 'Runs before variables are filled in and the request is sent: set variables or headers here.' : 'Runs when the response has arrived: write tests with pm.test and keep values for later requests.'}
      </div>
    </div>
  );
}
