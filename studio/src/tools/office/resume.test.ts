import { describe, expect, it } from 'vitest';
import { draftLetter, emptyLetter, emptyResume, fileBase, resumeText, sampleResume } from './_resume';

describe('résumé builder', () => {
  it('gives plain text with every filled section', () => {
    const t = resumeText(sampleResume());
    expect(t.split('\n')[0]).toBe('Priya Sharma');
    for (const h of ['SUMMARY', 'EXPERIENCE', 'EDUCATION', 'PROJECTS', 'SKILLS', 'CERTIFICATIONS', 'LANGUAGES']) expect(t).toContain(h);
    expect(t).toContain('- Planned and posted 60 reels');
  });
  it('leaves out empty sections', () => {
    const t = resumeText({ ...emptyResume(), name: 'A Person' });
    expect(t.trim()).toBe('A Person');
  });
  it('drafts a cover letter from the résumé', () => {
    const body = draftLetter(sampleResume(), { ...emptyLetter(), role: 'Marketing Executive', company: 'Sunrise Retail' });
    expect(body).toContain('Marketing Executive at Sunrise Retail');
    expect(body).toContain('Social Media Intern at Brightleaf Foods');
    expect(body.split('\n\n')).toHaveLength(3);
  });
  it('names files after the person', () => {
    expect(fileBase(sampleResume(), 'Resume')).toBe('Priya-Sharma-Resume');
    expect(fileBase(emptyResume(), 'Resume')).toBe('My-Resume');
  });
});
