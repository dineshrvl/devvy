import { defineTool } from '~/core/types';

export default defineTool({
  id: 'clocks', name: 'Clocks and Timers', category: 'utilities', icon: 'Timer',
  description: 'Stopwatch with laps, timer, countdown to a date, pomodoro, world clock with city search and a meeting planner, and metronome. Timers keep correct time in a background tab and can notify you when they end.',
  keywords: ['time', 'clock', 'alarm', 'laps', 'focus', 'tempo', 'bpm'],
  help: {
    summary: 'Six time tools on one screen, chosen with the tabs at the top: a stopwatch with laps, a timer, a countdown to a date, a pomodoro timer, a world clock with a meeting planner, and a metronome.',
    steps: [
      'Stopwatch: press Start, then Lap to mark split times. The fastest and slowest laps are marked, and laps can be copied or downloaded as CSV.',
      'Timer: set hours, minutes and seconds or pick a preset, add a label if you like, and press Start. "+1 min" adds a minute while it runs.',
      'Countdown: give the event a name and a date and time to see the days, hours, minutes and seconds until it, or since it once it has passed.',
      'Pomodoro: press Start to begin a focus session. Focus and break periods follow each other, with a long break after every few sessions; the lengths can be changed.',
      'World clock: search for a city, country or zone to add a clock. Open Meeting planner to see the working hours of every place side by side and pick a time; the top city is the one the day is planned from.',
      'Metronome: set the tempo in BPM (beats per minute) with the slider or by tapping "Tap tempo" in time, then press Start.',
    ],
    notes: [
      'Timers keep correct time when this tab is in the background or the device sleeps, because they work from the clock and not from counting ticks. Closing the app does not lose a running stopwatch, timer or pomodoro.',
      'Turn on Notify (top right) for a system notification when a timer, pomodoro phase or countdown ends. Your browser asks for permission the first time. If notifications are blocked, the tab title flashes instead.',
      'Sound (top right) plays an alarm at the end. Browsers allow sound only after you have clicked something on the page, so an alarm may be silent if the timer was restored without a click.',
      'A notification can only appear while the app is open somewhere, even in a background tab. It is not an alarm clock that wakes a closed app.',
      'The pomodoro method splits work into focus sessions (25 minutes by default) with short breaks, and a longer break after every fourth session. Turn on automatic start to run the cycle hands-free.',
      'The timer runs for up to just under 100 hours. The metronome covers 20 to 300 BPM with 1 to 12 beats in a bar, and can accent the first beat.',
      'World clock times use the time zone data on this device, including daylight saving. All settings are saved on this device.',
    ],
  },
  view: () => import('./_ClocksView'),
  savesState: true,
  aliases: [
    { id: 'stopwatch', name: 'Stopwatch', keywords: ['laps', 'lap timer', 'chronometer'] },
    { id: 'timer', name: 'Timer', keywords: ['alarm', 'egg timer', 'minutes', 'kitchen timer'] },
    { id: 'countdown-timer', name: 'Countdown to a date', keywords: ['days until', 'time since', 'event countdown'] },
    { id: 'pomodoro-timer', name: 'Pomodoro timer', keywords: ['focus', 'work sessions', 'breaks', 'tomato'] },
    { id: 'world-clock', name: 'World clock', keywords: ['time zones', 'cities', 'international time', 'meeting planner', 'overlap', 'working hours', 'schedule a call'] },
    { id: 'metronome', name: 'Metronome', keywords: ['bpm', 'tempo', 'beat', 'tap tempo', 'music practice'] },
  ],
});
