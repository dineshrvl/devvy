import { defineTool } from '~/core/types';

export default defineTool({
  id: 'mermaid-studio', name: 'Mermaid Diagram', category: 'text', icon: 'Workflow',
  description: 'Write a diagram as text in the Mermaid language and see it drawn as you type: flowcharts, sequence, class, state and ER diagrams, Gantt charts, pie charts, mind maps, timelines and more. Export SVG or PNG.',
  keywords: ['mermaid', 'diagram', 'flowchart', 'sequence diagram', 'gantt', 'class diagram', 'er diagram', 'state diagram', 'mind map', 'diagram as code', 'uml', 'graph'],
  view: () => import('./_MermaidView'),
  savesState: true,
  help: {
    summary: 'Mermaid is a small text language for diagrams: you describe the boxes and arrows in words and the picture is drawn for you. This screen is an editor with a live preview. Use it for a flowchart in a README, a sequence diagram for an API, a Gantt chart for a plan or an entity-relationship diagram for a database.',
    steps: [
      'Pick a template for the kind of diagram you want, or type your own text on the left.',
      'The preview on the right redraws about a third of a second after you stop typing. Zoom with the buttons above it.',
      'If the text has a mistake, the message under the editor says what Mermaid expected and on which line; the last good drawing stays in view.',
      'Export SVG for documents, slides and the web (sharp at any size), or PNG for places that only take pictures. Copy SVG puts the markup on the clipboard. Save keeps the text as a .mmd file.',
    ],
    example: { input: 'flowchart LR\n  A[Start] --> B{OK?}\n  B -- Yes --> C[Done]\n  B -- No --> A', output: 'A left-to-right flowchart: Start, a decision diamond, and Done, with a loop back on No' },
    notes: [
      'Templates: flowchart, sequence, class, state, entity relationship, Gantt, pie, mind map, timeline, Git graph, user journey, quadrant chart and XY chart. Mermaid has more types (C4, Sankey, block, packet, architecture, kanban, requirement); type their text directly.',
      'Choosing a template replaces the text, after asking if there are unsaved changes.',
      'Theme changes the colours of the drawing: Default, Neutral (greys, good for print), Dark, Forest and Base.',
      'Labels are drawn as SVG text, not HTML, so the exported SVG opens in any viewer and editor (Inkscape, Illustrator, Figma, Word, PowerPoint). The price is that Markdown formatting and HTML tags inside labels are not applied; use <br/> for a line break.',
      'PNG is drawn at the scale you choose (2x by default) on a white background, or on a dark one with the Dark theme. Very large diagrams are capped at 16,000 pixels on the longer side.',
      'The same diagrams work in the Markdown Editor: put the text in a code block marked ```mermaid.',
      'Everything runs on this device. The Mermaid library (version 11) is part of the app and is loaded when this screen opens. Links and scripts inside diagram text are disabled.',
      'The text is saved on this device as you type. In browsers that cannot write to files directly, Save becomes Download.',
    ],
  },
  aliases: [
    { id: 'mermaid-editor', name: 'Mermaid live editor', keywords: ['mermaid live', 'mermaid preview', 'mermaid to svg', 'mermaid to png'] },
    { id: 'flowchart-maker', name: 'Flowchart from text', keywords: ['flow chart', 'draw flowchart', 'text to diagram'] },
    { id: 'sequence-diagram', name: 'Sequence diagram from text', keywords: ['uml sequence', 'api diagram'] },
    { id: 'gantt-chart', name: 'Gantt chart from text', keywords: ['project plan', 'timeline chart'] },
  ],
});
