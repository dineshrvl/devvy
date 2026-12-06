import { defineTool } from '~/core/types';

export default defineTool({
  id: 'code-playground', name: 'HTML, CSS, JS and TypeScript Playground', category: 'developer', icon: 'AppWindow',
  description: 'Write HTML, CSS and JavaScript or TypeScript with a live sandboxed preview, an inspecting console, external scripts and stylesheets, three layouts, and sharing as a code, link or single HTML file. TypeScript is compiled on this device by the editor\'s own compiler.',
  help: {
    summary: 'A scratchpad for web code. Write HTML, CSS and JavaScript (or TypeScript) in three editors and see the page they make, live, beside them. Use it to try an idea, reproduce a bug or build a small demo without setting up a project.',
    steps: [
      'Type in the HTML, CSS and JS editors. With "Run as I type" on, the Preview updates as you go; otherwise press Run.',
      'Open the Console under the preview to see console.log output and errors, and to evaluate JavaScript in the page.',
      'Switch the script editor between JS and TS to write TypeScript.',
      'Add libraries or stylesheets by URL in the settings panel, for example a file from a CDN.',
      'Share it: copy a share code or link, or download the result as a single HTML file.',
    ],
    notes: [
      'To use it as an HTML playground, CSS playground or JavaScript playground, write only in that editor. The other two can stay empty, and for JavaScript alone the Console shows the output.',
      'The preview runs in a sandbox. Your code cannot read this app\'s data, cookies or storage, and localStorage and cookies are not available inside it. Scripts, forms, pop-ups and alert() do work.',
      'TypeScript is compiled on this device. Syntax errors stop the run; type errors are underlined in the editor but do not stop it.',
      'Turn on "Run script as an ES module" to use import from a URL and top-level await.',
      'External scripts and stylesheets are loaded from the internet by the preview and need a connection. Only http and https URLs are used.',
      'A share code or link contains the whole playground packed into text. Nothing is uploaded, so it works only for someone who opens it in this app. A long playground makes a long link.',
      'A downloaded HTML file runs on its own in any browser and can be opened here again for editing.',
      'Your code is saved in this browser as you type and restored next time. The Console keeps the last 500 lines.',
      'Layouts: Columns, Rows or Tabs. Preview width can be set to phone or tablet size to check a responsive design.',
    ],
  },
  keywords: ['codepen', 'jsfiddle', 'sandbox', 'live preview', 'try html', 'scratchpad', 'typescript playground', 'ts playground', 'console', 'share'],
  view: () => import('./_PlaygroundView'),
  aliases: [
    { id: 'html-playground', name: 'HTML playground', keywords: ['html editor', 'html preview', 'try html'] },
    { id: 'css-playground', name: 'CSS playground', keywords: ['css editor', 'css preview', 'try css'] },
    { id: 'javascript-playground', name: 'JavaScript playground', keywords: ['js playground', 'run javascript', 'js console', 'try javascript'] },
  ],
});
