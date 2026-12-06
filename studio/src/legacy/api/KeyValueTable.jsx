import React, { useRef, useState } from 'react';
import { Button, Icon, IconButton, TextInput, Tip, cn, formatBytes } from '@/kit';
import { bulkFromRows, emptyRow, isReference, isSensitiveName, rowsFromBulk } from './rest-model';

/**
 * Editable key / value rows with an enable box per row, used for query parameters, headers,
 * form fields and gRPC metadata. A blank row is always kept at the end.
 *
 * `secretNames`: rows whose name is sensitive (Authorization, Cookie, X-API-Key, token ...)
 * are masked and marked as kept in memory only. `files`: rows can carry a file (multipart).
 */
export default function KeyValueTable({
  rows, onChange, keyPlaceholder = 'Name', valuePlaceholder = 'Value', secretNames = false,
  bulk = false, files = null, onFile = null, emptyHint = null, suggestions = null,
}) {
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [shown, setShown] = useState({});
  const fileInput = useRef(null);
  const fileRow = useRef(null);
  const listId = useRef(`kv-${Math.random().toString(36).slice(2, 8)}`).current;

  const withBlank = (list) => (list.length && !list[list.length - 1].key && !list[list.length - 1].value ? list : [...list, emptyRow()]);
  const update = (id, patch) => onChange(withBlank(rows.map((r) => (r.id === id ? { ...r, ...patch } : r))));
  const remove = (id) => onChange(withBlank(rows.filter((r) => r.id !== id)));

  if (bulkMode) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-2 p-3">
        <textarea value={bulkText} onChange={(e) => setBulkText(e.target.value)} spellCheck={false}
          placeholder={'Name: value\n# Name: value   (a line starting with # is turned off)'}
          className="scroll-thin min-h-[120px] flex-1 resize-none rounded-md border border-line bg-raised p-2 font-mono text-xs text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none" />
        <div className="flex items-center gap-2">
          <Button variant="primary" onClick={() => { onChange(rowsFromBulk(bulkText)); setBulkMode(false); }}>Apply</Button>
          <Button onClick={() => setBulkMode(false)}>Cancel</Button>
          <span className="text-2xs text-fg-subtle">One per line, as "Name: value".</span>
        </div>
      </div>
    );
  }

  const count = rows.filter((r) => r.key || r.value).length;
  return (
    <div className="scroll-thin h-full min-h-0 overflow-auto p-3">
      <div className="mb-1.5 grid grid-cols-[20px_minmax(0,2fr)_minmax(0,3fr)_28px] items-center gap-1.5 px-0.5">
        <span />
        <span className="eyebrow">{keyPlaceholder}</span>
        <span className="eyebrow">{valuePlaceholder}</span>
        <span />
      </div>
      {rows.map((r) => {
        const sensitive = secretNames && isSensitiveName(r.key) && !isReference(r.value);
        const isFile = files && r.kind === 'file';
        const file = isFile ? files[r.id] : null;
        return (
          <div key={r.id} className="mb-1.5 grid grid-cols-[20px_minmax(0,2fr)_minmax(0,3fr)_28px] items-center gap-1.5">
            <input type="checkbox" checked={r.enabled} onChange={(e) => update(r.id, { enabled: e.target.checked })}
              aria-label={`Use ${r.key || 'this row'}`} className="h-3.5 w-3.5 justify-self-center accent-[rgb(var(--accent))]" />
            <TextInput value={r.key} placeholder={keyPlaceholder} list={suggestions ? listId : undefined}
              onChange={(e) => update(r.id, { key: e.target.value })} className={cn('font-mono', !r.enabled && 'opacity-50')} />
            <div className={cn('flex min-w-0 items-center gap-1', !r.enabled && 'opacity-50')}>
              {isFile ? (
                <button type="button" onClick={() => { fileRow.current = r.id; fileInput.current?.click(); }}
                  className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md border border-dashed border-line-strong bg-raised px-2 text-left text-xs text-fg-muted hover:text-fg">
                  <Icon name="Paperclip" size={12} className="shrink-0" />
                  <span className="truncate">{file ? `${file.name} (${formatBytes(file.size)})` : r.fileName ? `${r.fileName}: choose the file again` : 'Choose a file'}</span>
                </button>
              ) : (
                <div className="relative min-w-0 flex-1">
                  <TextInput value={r.value} placeholder={valuePlaceholder} type={sensitive && !shown[r.id] ? 'password' : 'text'} autoComplete="off"
                    onChange={(e) => update(r.id, { value: e.target.value })} className={cn('font-mono', sensitive && 'pr-14')} />
                  {sensitive && (
                    <span className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
                      <Tip label="Kept in memory only, not written to disk. Use a {{variable}} to keep it.">
                        <span className="flex h-5 w-5 items-center justify-center text-fg-subtle"><Icon name="ShieldCheck" size={12} /></span>
                      </Tip>
                      <button type="button" aria-label={shown[r.id] ? 'Hide value' : 'Show value'} onClick={() => setShown((s) => ({ ...s, [r.id]: !s[r.id] }))}
                        className="flex h-5 w-5 items-center justify-center rounded text-fg-subtle hover:text-fg"><Icon name={shown[r.id] ? 'EyeOff' : 'Eye'} size={12} /></button>
                    </span>
                  )}
                </div>
              )}
              {files && (
                <select value={r.kind === 'file' ? 'file' : 'text'} aria-label="Field type"
                  onChange={(e) => update(r.id, { kind: e.target.value, ...(e.target.value === 'text' ? { fileName: undefined } : { value: '' }) })}
                  className="h-7 shrink-0 rounded-md border border-line bg-raised px-1 text-2xs text-fg-muted focus:outline-none">
                  <option value="text">Text</option>
                  <option value="file">File</option>
                </select>
              )}
            </div>
            <IconButton label="Remove row" icon="X" size={13} onClick={() => remove(r.id)} disabled={rows.length === 1 && !r.key && !r.value} />
          </div>
        );
      })}
      {suggestions && <datalist id={listId}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>}
      {files && (
        <input ref={fileInput} type="file" className="hidden" onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && fileRow.current) { onFile?.(fileRow.current, f); update(fileRow.current, { fileName: f.name, kind: 'file' }); }
          e.target.value = '';
        }} />
      )}
      <div className="mt-2 flex items-center gap-2">
        <Button onClick={() => onChange([...rows, emptyRow()])}><Icon name="Plus" size={13} />Add row</Button>
        {bulk && <Button variant="ghost" onClick={() => { setBulkText(bulkFromRows(rows)); setBulkMode(true); }}><Icon name="ListPlus" size={13} />Bulk edit</Button>}
        {count === 0 && emptyHint && <span className="text-2xs text-fg-subtle">{emptyHint}</span>}
      </div>
    </div>
  );
}
