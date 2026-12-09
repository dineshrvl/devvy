import { defineTool } from '~/core/types';

export default defineTool({
  id: 'calculator', name: 'Scientific Calculator', category: 'utilities', icon: 'Calculator',
  description: 'Type or tap an expression: trigonometry, logs, complex numbers, matrices, units, variables, memory and saved history, with a graphing tab that plots functions of x.',
  keywords: ['calculator', 'trig', 'sin', 'cos', 'log', 'expression', 'math', 'nCr', 'graph', 'plot', 'complex', 'matrix', 'units'],
  help: {
    summary: 'A scientific calculator that works on whole expressions you type or tap, such as 2 * sin(30) + sqrt(16), and keeps a history of results. It also handles variables, your own functions, complex numbers, matrices and units, and has a Graph tab that plots functions of x.',
    steps: [
      'Type an expression or tap the keys. The answer appears as you type; press Enter or = to add it to the history.',
      'Reuse results: ans is the last answer, the up and down arrows recall earlier entries, and clicking a line in History puts it back.',
      'Store a value with a name, for example rate = 0.07, and use the name in later sums. Define a function with f(x) = x^2 + 1.',
      'Memory: M+ adds the current result to memory and M− subtracts it, MR inserts it and MC clears it.',
      'To draw a graph, open the Graph tab and type a formula in x after "y =". Drag to move, scroll to zoom, and move the pointer over the graph to read values.',
    ],
    example: { input: '2 * sin(30) + sqrt(16)', output: '5', note: 'In Degrees mode, where sin(30) is 0.5.' },
    notes: [
      'Set Degrees or Radians at the top right before using sin, cos and tan. The setting also applies to the graph.',
      'The ln key is the natural logarithm and types log( ; the log key is base 10 and types log10( . Factorial is n!, and nCr and nPr type combinations( and permutations( , each taking n and r separated by a comma.',
      'Units convert with "to", for example 90 km/h to m/s or 72 degF to degC. Matrices use square brackets with ; between rows: [1, 2; 3, 4]. The Examples tab lists more.',
      'Results are shown to 12 significant digits. For exact large whole numbers use bignumber, for example bignumber(2)^200.',
      'The graph marks where each curve crosses zero inside the view, and its buttons fit the height to the curves, set the same scale on both axes, and save the picture as PNG or the values as CSV.',
      'History (the last 200 lines), variables and graph curves are saved on this device and return next time. Functions you define are not saved.',
    ],
  },
  view: () => import('./_CalculatorView'),
  savesState: true,
  aliases: [
    { id: 'scientific-calculator', name: 'Scientific calculator', keywords: ['trig', 'log', 'powers', 'roots'] },
    { id: 'scientific-calculator-pro', name: 'Scientific calculator with history and memory', keywords: ['factorial', 'nCr', 'nPr', 'memory', 'history', 'variables', 'graphing calculator', 'plot function', 'complex numbers', 'matrix calculator'] },
  ],
});
