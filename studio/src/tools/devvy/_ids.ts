/**
 * Screens carried over from devvy v1. `legacyId` is the v1 tool id: it is what the v1 component
 * receives as `toolId`, and what saved items in collections store as `tool_id`, so items saved
 * by v1 open here and items saved here still open in v1.
 */
export interface LegacyScreen { id: string; legacyId: string }

export const LEGACY_SCREENS: LegacyScreen[] = [
  { id: 'sheet-vue', legacyId: 'sheet-vue' },
  { id: 'rest-api-tester', legacyId: 'rest-api-tester' },
  { id: 'grpc-tester', legacyId: 'grpc-tester' },
  { id: 'openapi-to-tests', legacyId: 'openapi-to-tests' },
  { id: 'swagger-payload-builder', legacyId: 'swagger-payload-builder' },
  { id: 'ui-recorder', legacyId: 'ui-recorder' },
  { id: 'docker-ui', legacyId: 'docker-ui' },
  { id: 'kafka-topic-viewer', legacyId: 'kafka-topic-viewer' },
  { id: 'filebeat-viewer', legacyId: 'filebeat-viewer' },
  { id: 's3-visualizer', legacyId: 's3-visualizer' },
  { id: 'cron-manager', legacyId: 'cron-manager' },
  { id: 'shell-executor', legacyId: 'shell-executor' },
  { id: 'code-executor', legacyId: 'code-executor' },
  { id: 'vector-viewer', legacyId: 'vector-viewer' },
  { id: 'smart-json-diff', legacyId: 'smart-json-diff' },
  { id: 'json-compare', legacyId: 'json-compare' },
  { id: 'json-filter', legacyId: 'json-filter' },
  { id: 'json-aggregator', legacyId: 'json-aggregator' },
  { id: 'json-path-finder', legacyId: 'json-path-finder' },
  { id: 'json-path-extract', legacyId: 'json-path-extract' },
  { id: 'json-tree-view', legacyId: 'json-tree-view' },
  { id: 'data-generator', legacyId: 'data-generator' },
  { id: 'data-compare', legacyId: 'data-compare' },
  { id: 'code-compare', legacyId: 'code-compare' },
  { id: 'markdown-visualizer', legacyId: 'markdown-preview' },
  { id: 'ssl-cert-generator', legacyId: 'ssl-cert-generator' },
  { id: 'repayment-calculator', legacyId: 'repayment-calculator' },
  { id: 'ai-assistant', legacyId: 'ai-assistant' },
  { id: 'devvy-connections', legacyId: 'devvy-connections' },
];

/** Other v1 ids that mean one of the screens above. */
const V1_ALIASES: Record<string, string> = { 'api-tester': 'rest-api-tester' };

/** Screens whose tab state is worth saving to a collection. */
const NOT_SAVABLE = new Set(['ai-assistant', 'devvy-connections']);

const byScreen = new Map(LEGACY_SCREENS.map((s) => [s.id, s]));
const byLegacy = new Map(LEGACY_SCREENS.map((s) => [s.legacyId, s]));

/** v2 screen id for a saved item's `tool_id`, if the tool was carried over. */
export function screenForSavedTool(toolId: string): string | undefined {
  return (byLegacy.get(V1_ALIASES[toolId] ?? toolId) ?? byScreen.get(toolId))?.id;
}
/** v1 tool id for a v2 screen id, if its state can be saved to a collection. */
export function savableLegacyId(screenId: string): string | undefined {
  return NOT_SAVABLE.has(screenId) ? undefined : byScreen.get(screenId)?.legacyId;
}
