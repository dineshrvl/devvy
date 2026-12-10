import { describe, expect, it } from 'vitest';
import { camelCase, constantCase, dotCase, kebabCase, pascalCase, pathCase, sentenceCase, snakeCase, words } from './case-converter';
import { slugify, titleCase } from './_caseConverterRun';
import tool from './case-converter';

// The old one-case modes are aliases of All cases with "Convert to" preset.
const run = (id: string, src: string, opt: Record<string, unknown> = {}) => {
  const a = tool.aliases!.find((x) => x.id === id)!;
  const m = tool.modes!.find((x) => x.id === a.mode)!;
  return m.run({ input: { src }, opt: { lines: true, ...a.opt, ...opt }, files: {}, api: {} as any, signal: new AbortController().signal }) as any;
};

describe('words', () => {
  it('splits every naming style', () => {
    expect(words('userProfileImage')).toEqual(['user', 'Profile', 'Image']);
    expect(words('XMLHttpRequest')).toEqual(['XML', 'Http', 'Request']);
    expect(words('get_user-by.id/now')).toEqual(['get', 'user', 'by', 'id', 'now']);
    expect(words('version2Beta')).toEqual(['version2', 'Beta']);
    expect(words("  don't  stop ")).toEqual(['dont', 'stop']);
    expect(words('élan Vital')).toEqual(['élan', 'Vital']);
  });
});

describe('identifier cases', () => {
  const src = 'user profile image URL';
  it('converts to each style', () => {
    expect(camelCase(src)).toBe('userProfileImageUrl');
    expect(pascalCase(src)).toBe('UserProfileImageUrl');
    expect(snakeCase(src)).toBe('user_profile_image_url');
    expect(kebabCase(src)).toBe('user-profile-image-url');
    expect(constantCase(src)).toBe('USER_PROFILE_IMAGE_URL');
    expect(dotCase(src)).toBe('user.profile.image.url');
    expect(pathCase(src)).toBe('user/profile/image/url');
  });
  it('converts between styles', () => {
    expect(snakeCase('XMLHttpRequest')).toBe('xml_http_request');
    expect(camelCase('FONT_SIZE_LARGE')).toBe('fontSizeLarge');
    expect(kebabCase('getUserByID')).toBe('get-user-by-id');
  });
  it('the modes treat each line as its own name', async () => {
    expect((await run('snake-case', 'fooBar\n\nbaz qux', { lines: true })).value).toBe('foo_bar\n\nbaz_qux');
    expect((await run('camel-case', 'foo bar\nbaz qux', { lines: false })).value).toBe('fooBarBazQux');
    expect((await run('uppercase', 'straße')).value).toBe('STRASSE');
    expect((await run('lowercase', 'ÀB')).value).toBe('àb');
  });
});

describe('prose cases', () => {
  it('sentence case', () => {
    expect(sentenceCase('the QUICK fox. it ran! did i see it? yes')).toBe('The quick fox. It ran! Did I see it? Yes');
    expect(sentenceCase('getUserById')).toBe('Get user by id');
    expect(sentenceCase('first line\nsecond line')).toBe('First line\nSecond line');
  });
  it('title case', () => {
    expect(titleCase('the lord of the rings: the return of the king')).toBe('The Lord of the Rings: The Return of the King');
    expect(titleCase('a tale of two cities', { smallWords: false })).toBe('A Tale Of Two Cities');
    expect(titleCase('NASA and the iPhone launch')).toBe('NASA and the iPhone Launch');
    expect(titleCase('SHOUTING HEADLINE IN CAPS')).toBe('Shouting Headline in Caps');
    expect(titleCase('user_profile_image')).toBe('User Profile Image');
    expect(titleCase('state-of-the-art design')).toBe('State-Of-The-Art Design');
  });
});

describe('slugify', () => {
  it('removes accents and punctuation', () => {
    expect(slugify('10 Tips & Tricks for Café Owners — 2025 Edition!')).toBe('10-tips-and-tricks-for-cafe-owners-2025-edition');
    expect(slugify('Über uns: Straße und Ærø')).toBe('uber-uns-strasse-und-aero');
    expect(slugify("  It's   a   test  ")).toBe('its-a-test');
    expect(slugify('Hello World', { separator: '_', lowercase: false })).toBe('Hello_World');
    expect(slugify('a.b', { separator: '.' })).toBe('a.b');
    expect(slugify('!!!')).toBe('');
  });
  it('cuts long slugs at a word', () => {
    expect(slugify('the quick brown fox jumps', { maxLength: 12 })).toBe('the-quick');
    expect(slugify('the quick brown fox jumps', { maxLength: 9 })).toBe('the-quick');
    expect(slugify('supercalifragilistic', { maxLength: 5 })).toBe('super');
  });
});
