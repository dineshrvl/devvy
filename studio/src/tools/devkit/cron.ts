import { defineTool } from '~/core/types';

export { explainCron, formatIn, untilText, parseCron, nextRuns, convertFlavour } from './_cron';
export type { CronInfo } from './_cron';

export default defineTool({
  id: 'cron-studio', name: 'Cron Helper', category: 'developer', icon: 'CalendarClock',
  description: 'Build, explain and test cron schedules: Unix, seconds-first, Quartz and AWS EventBridge syntax, with next run times in any time zone.',
  help: {
    summary: 'Cron is the standard way to tell a server "run this job every day at 9" using a short code of five or six fields, such as 0 9 * * *. This screen builds a cron expression for you, explains any expression in plain words, and lists exactly when it will next run.',
    steps: [
      'To understand an existing schedule, paste the expression into the box. The Result panel says when it runs and lists the next run times.',
      'To build one, click a common schedule or use the Builder: for each field (minute, hour, day of month, month, day of week) choose Every, Every N, Specific values or a Range.',
      'Choose the Syntax your system uses: Unix (crontab, GitHub Actions, Kubernetes), seconds-first (Spring, node-cron), Quartz or AWS EventBridge. Switching converts the expression where possible.',
      'Set the time zone the job will run in, then check the Next runs table. Download it as CSV if needed.',
      'Copy the expression, or a ready snippet from "Use it in".',
    ],
    notes: [
      'The dialects differ in ways that break schedules. Unix has five fields and counts Sunday as 0. Quartz and AWS add fields, count Sunday as 1, and need a ? in one of the two day fields. The "Syntax reference" at the bottom lists every symbol.',
      'In Unix cron, if both day of month and day of week are set, the job runs when either one matches, not both.',
      'Next runs are worked out for the time zone you choose. Your scheduler may use another: GitHub Actions and EventBridge rules always run in UTC, and a crontab uses the server\'s own zone.',
      'When clocks change for daylight saving, a job in the skipped hour runs straight after the change, and a job in the repeated hour runs once.',
      'Shortcuts such as @daily are understood but have no fields to edit. Use "Expand it" to turn one into a normal expression.',
      'Nothing is scheduled or run here. The expression, syntax and time zone are remembered in this browser.',
    ],
  },
  keywords: ['crontab', 'schedule', 'cron expression', 'next run', 'quartz', 'eventbridge', 'cron builder', 'cron generator'],
  view: () => import('./_CronView'),
  savesState: true,
  aliases: [{ id: 'cron-helper', name: 'Cron expression builder', keywords: ['crontab', 'cron parser', 'cron schedule', 'quartz cron', 'cron generator', 'next run times'] }],
});
