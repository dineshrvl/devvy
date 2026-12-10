import { describe, expect, it } from 'vitest';
import { runMode } from '~/core/runner';
import { getTool } from '~/core/registry';
import { suggestHashtags } from './_hashtags';

describe('caption and hashtag helper', () => {
  it('suggests tags from the caption and its topics', () => {
    const s = suggestHashtags('New on the menu: masala chai cake, baked fresh in our little cafe. Cake lovers, come try!');
    expect(s.fromWords[0]).toBe('#Cake');
    expect(s.topics[0]).toBe('food');
    expect(s.fromTopics).toContain('#Foodie');
  });
  it('builds a post within the platform limit', async () => {
    const tool = getTool('social-text')!;
    // The helper is the Hashtags mode set to suggest.
    const mode = tool.modes!.find((m) => m.id === 'hashtag-formatter')!;
    const r = await runMode(mode, { input: { src: 'Morning run by the beach before work. Feeling great!' }, opt: { task: 'suggest', platform: 'instagram', extra: 'goa' }, files: {} }, [], undefined as never, new AbortController().signal);
    expect(r.error).toBeUndefined();
    const out = r.output as Extract<NonNullable<typeof r.output>, { kind: 'multi' }>;
    const ready = (out.parts[0].output as { value: string }).value;
    const tags = ready.split('\n\n')[1].split(' ');
    expect(tags.length).toBe(5);
    expect(tags[0]).toBe('#Goa');
  });
});
