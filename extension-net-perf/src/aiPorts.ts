/**
 * The AI model for Dmeter in VS Code, when the dmeter.ai.enabled setting is on: Claude through the
 * Anthropic API (key in the secret storage, else the SDK's own credentials), or one of the editor's
 * language models (vscode.lm, e.g. from Copilot). Off by default; nothing is sent anywhere while it is off.
 */
import * as vscode from 'vscode';
import { loadHeavy } from './core/app/planHost';

export const AI_KEY = 'dmeter.ai.anthropicKey';
const cfg = () => vscode.workspace.getConfiguration('dmeter.ai');
export const aiEnabled = () => cfg().get<boolean>('enabled') === true;

/** The editor's own language models (vscode.lm): the first one that matches the setting's family, else any. */
function vscodeProvider(): { name: string; complete(system: string, user: string): Promise<string> } | null {
  const lm = (vscode as unknown as { lm?: typeof vscode.lm }).lm;
  if (!lm?.selectChatModels) return null;
  return {
    name: 'the editor\'s language model',
    async complete(system, user) {
      const fam = cfg().get<string>('vscodeFamily') || undefined;
      const models = await lm.selectChatModels(fam ? { family: fam } : {});
      if (!models.length) throw new Error('No language model is available in this editor (sign in to Copilot, or switch dmeter.ai.provider to claude).');
      const m = models[0];
      const res = await m.sendRequest([vscode.LanguageModelChatMessage.User(`${system}\n\n${user}`)], {}, new vscode.CancellationTokenSource().token);
      let text = '';
      for await (const part of res.text) text += part;
      return text.trim();
    },
  };
}

export function aiPorts(ctx: vscode.ExtensionContext) {
  return {
    aiEnabled,
    ai: async () => {
      if (!aiEnabled()) return null;
      if (cfg().get<string>('provider') === 'vscode') return vscodeProvider();
      const { anthropicProvider } = await loadHeavy();
      return anthropicProvider({ apiKey: (await ctx.secrets.get(AI_KEY)) || undefined, model: cfg().get<string>('model') || undefined });
    },
  };
}
