/**
 * The heavy parts of Dmeter (SSH, the JMX reader/writer, k6 generation and runtime, runners, reports),
 * loaded by the host on first use only. The extension build puts this module in its own file
 * (dist/dmeter-heavy.js), so an editor that never runs a plan never even parses it.
 */
export { runDistributed } from '../distributed/distRun';
export { connectNode } from '../distributed/ssh';
export { testConnection, installK6 } from '../distributed/nodeOps';
export { hostKeyId } from '../distributed/knownHosts';
export { normalizeNode, validateNode } from '../distributed/nodes';
export { jmxToPlan, planToJmx, extractSecrets, type ImportReport } from '../plan/jmx';
export { planToK6 } from '../plan/k6gen';
export { preparePlanRun, loadIncludes, envNamesOfPlan } from '../run/prepare';
export { runPlanLocally } from '../run/planRun';
export { planReportHtml, planRunRecord } from '../run/planReport';
export { findOrphans, stopOrphan } from '../run/proc';
export { recoverOrphans } from '../run/recover';
export { prepareScript, inspectScript, pickNodes } from '../script/scriptRun';
export { loadQpt } from '../suite/qpt';
export { runSuite } from '../suite/engine';
export { runReportHtml } from '../run/runReport';
export { compareTicks, listHistory, readSummary, defaultBaseline } from '../run/compare';
export { insightsOf } from '../run/insights';
export { anthropicProvider, writeSuite, explainRun, AiError, type AiProvider } from '../ai/ai';
