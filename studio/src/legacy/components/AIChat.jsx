import React from 'react';
import { Badge, Button, ConnectionsButton, Icon, Note, NotConnected, TextInput } from '@/kit';
import { CONNECTION_KEYS, isReference, useConnections } from '@/lib/connections';

const PROVIDERS = { openai: 'OpenAI', anthropic: 'Anthropic', azure: 'Azure OpenAI', ollama: 'Ollama', custom: 'Custom endpoint' };
/** Providers that run locally and need an address instead of a key. */
const KEYLESS = new Set(['ollama']);

/** What the LLM / AI connection holds, without revealing the key. */
export function llmStatus(config) {
  const c = config && typeof config === 'object' ? config : {};
  const provider = String(c.provider ?? '').trim();
  const hasKey = !!String(c.apiKey ?? '').trim();
  const hasUrl = !!String(c.apiUrl ?? '').trim();
  const configured = !!provider && (hasKey || (hasUrl && (KEYLESS.has(provider) || provider === 'custom')));
  return {
    configured, provider, providerName: PROVIDERS[provider] ?? provider, model: String(c.model ?? '').trim(), hasKey, hasUrl,
    keyKind: !hasKey ? 'none' : isReference(c.apiKey) ? 'variable' : 'typed',
  };
}

/**
 * AI Assistant. This build has no connection to a model: the backend's /api/ai/chat route
 * answers with fixed sample text whatever it is asked, so the screen does not send messages to
 * it or show its text as answers. It reports what is configured and where to set it.
 */
function AIChat({ embedded = true, isOpen = true }) {
  const [config] = useConnections(CONNECTION_KEYS.llm, {});
  const s = llmStatus(config);
  if (!isOpen) return null;

  const later = (
    <Note className="mt-3">
      Replies from a model are planned for a later release. Until then this screen sends nothing: the backend's assistant route returns the same fixed sample text for any question, and showing that as an answer would be misleading.
    </Note>
  );

  return (
    <div className={embedded ? 'flex h-full min-h-0 flex-col bg-canvas' : 'flex h-96 flex-col rounded-lg border border-line bg-canvas'}>
      <div className="min-h-0 flex-1 overflow-auto scroll-thin">
        {s.configured ? (
          <NotConnected icon="Sparkles" title="A provider is set, but the assistant is not connected to it yet" action={<ConnectionsButton label="Open Connections (LLM / AI)" />}>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone="accent">{s.providerName}</Badge>
              {s.model && <Badge>{s.model}</Badge>}
              <Badge>{s.keyKind === 'variable' ? 'key from a variable' : s.keyKind === 'typed' ? 'key set' : 'no key (local endpoint)'}</Badge>
            </div>
            {later}
          </NotConnected>
        ) : (
          <NotConnected icon="Sparkles" title="No AI provider key is configured" action={<ConnectionsButton label="Open Connections (LLM / AI)" />}
            steps={[
              <>Open Connections and choose <b className="font-medium text-fg">LLM / AI</b>.</>,
              <>Pick a provider and model{s.provider && !s.hasKey ? <> (currently {s.providerName}, without a key)</> : null}, then enter its API key. Use a secret variable such as <code className="font-mono">{'{{openai_key}}'}</code> to keep the key across sessions; a key typed in directly stays in memory only.</>,
              'For a local server (Ollama or another OpenAI-compatible endpoint) set the API URL instead of a key.',
            ]}>
            The assistant needs a model provider to answer. None is set up on this device.
            {later}
          </NotConnected>
        )}
      </div>
      <form className="flex shrink-0 items-center gap-2 border-t border-line bg-panel p-2" onSubmit={(e) => e.preventDefault()}>
        <TextInput disabled placeholder="Sending is off until the assistant is connected to a provider" aria-label="Message" />
        <Button variant="primary" disabled type="submit"><Icon name="Send" size={13} />Send</Button>
      </form>
    </div>
  );
}

export default AIChat;
