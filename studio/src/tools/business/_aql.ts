/** AQL lists for the Quality tools' options, kept apart from the sampling tables in _quality.ts so the options load without them. */

export const AQLS = [0.010, 0.015, 0.025, 0.040, 0.065, 0.10, 0.15, 0.25, 0.40, 0.65, 1.0, 1.5, 2.5, 4.0, 6.5, 10, 15, 25, 40, 65, 100, 150, 250, 400, 650, 1000];
export type Level = 'S-1' | 'S-2' | 'S-3' | 'S-4' | 'I' | 'II' | 'III';
export const LEVELS: Level[] = ['S-1', 'S-2', 'S-3', 'S-4', 'I', 'II', 'III'];
