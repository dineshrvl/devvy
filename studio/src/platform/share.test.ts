import { describe, expect, it } from 'vitest';
import {
  devvyLink, discordMessage, isAllowedShareUrl, MAX_MAILTO, MAX_TARGET_URL, shareAction, slackMessage, TARGETS,
  toolLink, withLink, xLength, type ShareAction,
} from './share';

const url = 'https://thedevvy.com/tools/json-tools/';
const text = 'I use Devvy & it’s "great" #1 100% = ok?';
const open = (a: ShareAction) => { expect(a.kind).toBe('open'); return new URL((a as { url: string }).url); };

describe('share links', () => {
  it('links to the tool page and Devvy (or the team page), with no tracking parameters', () => {
    expect(toolLink('json-tools')).toBe('https://thedevvy.com/tools/json-tools/');
    expect(toolLink('../x?y')).toBe('https://thedevvy.com/tools/');
    expect(devvyLink()).toBe('https://thedevvy.com/');
    expect(devvyLink('marketing')).toBe('https://thedevvy.com/teams/marketing/');
    expect(devvyLink('bad id/..')).toBe('https://thedevvy.com/');
    for (const t of TARGETS) {
      const a = shareAction(t.id, { text, url });
      const s = a.kind === 'open' ? a.url : a.kind === 'copy' ? a.text : '';
      expect(s).not.toMatch(/utm_|fbclid|gclid|[?&]ref=/i);
    }
  });

  it('puts the link at the end of the message once', () => {
    expect(withLink('hi', url)).toBe(`hi\n${url}`);
    expect(withLink(`see ${url} now`, url)).toBe(`see ${url} now`);
  });
});

describe('each target', () => {
  it('WhatsApp: wa.me with the message and link in text', () => {
    const u = open(shareAction('whatsapp', { text, url }));
    expect(u.origin + u.pathname).toBe('https://wa.me/');
    expect(u.searchParams.get('text')).toBe(`${text}\n${url}`);
  });

  it('Email: mailto with subject and body, spaces as %20 (not +)', () => {
    const a = shareAction('email', { text, url, subject: 'Devvy & you' });
    const raw = (a as { url: string }).url;
    expect(raw.startsWith('mailto:?subject=Devvy%20%26%20you&body=')).toBe(true);
    expect(raw).not.toContain('+');
    expect(decodeURIComponent(raw.split('body=')[1])).toBe(`${text}\n${url}`);
  });

  it('Email: refuses past the mailto limit', () => {
    const a = shareAction('email', { text: 'x'.repeat(MAX_MAILTO), url });
    expect(a.kind).toBe('unavailable');
  });

  it('Telegram: url and text apart', () => {
    const u = open(shareAction('telegram', { text, url }));
    expect(u.origin + u.pathname).toBe('https://t.me/share/url');
    expect(u.searchParams.get('url')).toBe(url);
    expect(u.searchParams.get('text')).toBe(text);
  });

  it('Teams: href and msgText; over 200 characters is refused', () => {
    const u = open(shareAction('teams', { text, url }));
    expect(u.origin + u.pathname).toBe('https://teams.microsoft.com/share');
    expect(u.searchParams.get('href')).toBe(url);
    expect(u.searchParams.get('msgText')).toBe(text);
    const long = shareAction('teams', { text: 'a'.repeat(201), url });
    expect(long).toMatchObject({ kind: 'unavailable' });
    expect((long as { reason: string }).reason).toContain('200');
    expect(shareAction('teams', { text: 'a'.repeat(200), url }).kind).toBe('open');
  });

  it('LinkedIn: the link only', () => {
    const u = open(shareAction('linkedin', { text, url }));
    expect(u.origin + u.pathname).toBe('https://www.linkedin.com/sharing/share-offsite/');
    expect([...u.searchParams.keys()]).toEqual(['url']);
    expect(u.searchParams.get('url')).toBe(url);
  });

  it('X: intent/tweet with text and url; 280 with a link counted as 23', () => {
    const u = open(shareAction('x', { text, url }));
    expect(u.origin + u.pathname).toBe('https://x.com/intent/tweet');
    expect(u.searchParams.get('text')).toBe(text);
    expect(u.searchParams.get('url')).toBe(url);
    expect(xLength('a'.repeat(256), url)).toBe(280);
    expect(shareAction('x', { text: 'a'.repeat(256), url }).kind).toBe('open');
    expect(shareAction('x', { text: 'a'.repeat(257), url }).kind).toBe('unavailable');
    // A long link inside the text counts as 23 too.
    expect(xLength(`see https://example.com/${'p'.repeat(200)}`, '')).toBe(4 + 23);
  });

  it('Reddit: url and the first line as title', () => {
    const u = open(shareAction('reddit', { text: `Title line\nmore`, url }));
    expect(u.origin + u.pathname).toBe('https://www.reddit.com/submit');
    expect(u.searchParams.get('url')).toBe(url);
    expect(u.searchParams.get('title')).toBe('Title line');
    expect(shareAction('reddit', { text: 't'.repeat(301), url }).kind).toBe('unavailable');
  });

  it('Slack: mrkdwn copied, Slack opened, with a toast', () => {
    const a = shareAction('slack', { text: 'a < b & c > d', url });
    expect(a).toEqual({ kind: 'copy', text: `a &lt; b &amp; c &gt; d\n<${url}>`, open: 'slack://open', toast: 'Copied — paste in Slack' });
    expect(slackMessage(`x ${url}`, url)).toBe(`x\n<${url}>`);
  });

  it('Discord: markdown copied, the link without a large preview', () => {
    expect(shareAction('discord', { text: 'hi', url })).toEqual({ kind: 'copy', text: `hi\n<${url}>`, toast: 'Copied — paste in Discord' });
    expect(discordMessage('', url)).toBe(`<${url}>`);
  });

  it('Copy link: the link alone', () => {
    expect(shareAction('copy', { text, url })).toMatchObject({ kind: 'copy', text: url });
  });

  it('refuses any link longer than a target takes', () => {
    const a = shareAction('whatsapp', { text: 'é'.repeat(MAX_TARGET_URL), url });
    expect(a.kind).toBe('unavailable');
  });

  it('every link it builds is allowed by the host allowlist', () => {
    for (const t of TARGETS) {
      const a = shareAction(t.id, { text, url });
      if (a.kind === 'open') expect(isAllowedShareUrl(a.url)).toBe(true);
      if (a.kind === 'copy' && a.open) expect(isAllowedShareUrl(a.open)).toBe(true);
    }
  });
});

describe('the allowlist', () => {
  it('allows the share sites, mailto: and slack://open only', () => {
    for (const ok of ['https://wa.me/?text=a', 'https://t.me/share/url?url=x', 'https://teams.microsoft.com/share?href=x', 'https://www.linkedin.com/sharing/share-offsite/?url=x',
      'https://x.com/intent/tweet?text=a', 'https://www.reddit.com/submit?url=x', 'https://thedevvy.com/', 'https://app.thedevvy.com/open#d=abc', 'mailto:?subject=a&body=b', 'slack://open']) {
      expect(isAllowedShareUrl(ok), ok).toBe(true);
    }
    for (const bad of ['http://wa.me/?text=a', 'https://evil.com/', 'https://wa.me.evil.com/', 'https://user:pw@wa.me/', 'https://wa.me:8443/', 'javascript:alert(1)',
      'file:///etc/passwd', 'slack://channel?id=1', 'vscode://x', 'https://x.com/a b', 'mailto:a@b.com<script>', 'mailto:?body=' + 'x'.repeat(MAX_MAILTO), 42, null, '']) {
      expect(isAllowedShareUrl(bad), String(bad)).toBe(false);
    }
  });
});
