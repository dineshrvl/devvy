import React, { useEffect, useState } from 'react';
import { Handle, Panel, PanelGroup } from '@/kit';
import { JsonSource, persistable, useJsonClient, useJsonDoc, usePersist } from '@/json/ui';
import { DEFAULT_VIEW, NodeDetail, TreePane } from '@/json/TreePane';
import { toPointer } from '@/json/core';
import { SAMPLE_ORDERS } from '@/json/samples';

/**
 * JSON Tree View: explore a document as a collapsible tree. The document is parsed in a Web
 * Worker and the tree asks for one page of rows at a time, so very large files stay usable.
 */
function JSONTreeView({ tab, setTabs }) {
  const client = useJsonClient();
  const doc = useJsonDoc(client, 'main', tab.data?.input ?? SAMPLE_ORDERS, { stats: true });
  const persist = usePersist(tab, setTabs);
  const [view, setView] = useState({ ...DEFAULT_VIEW, ...(tab.data?.view ?? {}), level: tab.data?.view?.level ?? tab.data?.expandLevel ?? DEFAULT_VIEW.level });
  const [picked, setPicked] = useState(null);

  useEffect(() => { persist({ input: persistable(doc.text) }); }, [doc.text, persist]);
  useEffect(() => { persist({ view: { ...view, q: '' } }); }, [view, persist]);
  useEffect(() => { setPicked(null); }, [doc.version]);

  return (
    <PanelGroup direction="horizontal" autoSaveId="devvy:json-tree" className="h-full">
      <Panel defaultSize={30} minSize={15}><JsonSource doc={doc} client={client} sample={SAMPLE_ORDERS} /></Panel>
      <Handle />
      <Panel defaultSize={42} minSize={20}>
        <TreePane client={client} doc={doc} view={view} onView={(p) => setView((v) => ({ ...v, ...p }))}
          selected={picked ? toPointer(picked) : null} onSelect={(path) => setPicked(path)} />
      </Panel>
      <Handle />
      <Panel defaultSize={28} minSize={15}><NodeDetail client={client} doc={doc} path={picked} /></Panel>
    </PanelGroup>
  );
}

export default JSONTreeView;
