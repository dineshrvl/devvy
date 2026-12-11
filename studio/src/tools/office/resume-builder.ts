import { defineTool } from '~/core/types';

export default defineTool({
  id: 'resume-builder', name: 'Résumé and CV Builder', category: 'office', icon: 'IdCard',
  description: 'Write a résumé or CV and a matching cover letter from simple sections, pick a template and colour, see it as you type and save a PDF with real, selectable text. Everything stays on this device.',
  keywords: ['resume', 'cv', 'curriculum vitae', 'resume maker', 'cv maker', 'cover letter', 'job application', 'biodata', 'student resume', 'fresher resume', 'ats'],
  view: () => import('./_ResumeView'),
  savesState: true,
  aliases: [
    { id: 'cv-maker', name: 'CV maker', keywords: ['curriculum vitae', 'cv template', 'biodata'] },
    { id: 'cover-letter', name: 'Cover letter', keywords: ['application letter', 'job letter', 'covering letter'] },
  ],
  help: {
    summary: 'Builds a one- or two-page résumé (or CV) and a cover letter for job and internship applications. Fill in the sections, choose one of four templates and a colour, check the live preview and save a PDF. The PDF has real text, so job sites and applicant tracking systems can read it.',
    steps: [
      'Press the flask button to see an example, or start typing in About you.',
      'Add jobs, courses and projects. Write one point per line under each job: start with a verb and add a number where you can ("Grew followers from 800 to 6,000").',
      'Open Design to pick Classic, Modern, Sidebar or Compact, a colour and the paper size.',
      'On a phone, switch between Edit and Preview at the top.',
      'Press PDF to save or share it. Copy gives plain text for sites that ask you to paste your résumé.',
      'Switch to Cover letter, fill in the role and company, and press "Draft from my résumé" for a first draft to edit.',
    ],
    notes: [
      'Everything you type is kept on this device (in this browser or app) and comes back next time. Nothing is uploaded.',
      'The cover letter draft is a fill-in template made from your résumé on this device. It does not use AI and sends nothing anywhere.',
      'Sidebar puts contact details, skills, certifications and languages in a coloured side column. Some applicant tracking systems read two columns less well: use Classic or Compact when applying through large job portals.',
      'The PDF uses Noto Sans, which covers Latin, Greek and Cyrillic letters. Names in other scripts may need a different tool.',
    ],
  },
});
