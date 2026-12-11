import { defineTool } from '~/core/types';

export default defineTool({
  id: 'code-playground', name: 'HTML, CSS, JS, TypeScript and React Playground', category: 'developer', icon: 'AppWindow',
  description: 'Write HTML, CSS and JavaScript or TypeScript with a live sandboxed preview, an inspecting console, external scripts and stylesheets, three layouts, and sharing as a code, link or single HTML file. TypeScript, JSX and TSX are compiled on this device by the editor\'s own compiler, and React comes from the app itself, not a CDN.',
  help: {
    summary: 'A scratchpad for web code. Write HTML, CSS and JavaScript (or TypeScript) in three editors and see the page they make, live, beside them. Use it to try an idea, reproduce a bug or build a small demo without setting up a project.',
    steps: [
      'Type in the HTML, CSS and JS editors. With "Run as I type" on, the Preview updates as you go; otherwise press Run.',
      'Open the Console under the preview to see console.log output and errors, and to evaluate JavaScript in the page.',
      'Switch the script editor between JS, TS, JSX and TSX. JSX and TSX are for React components: write tags such as <App /> in the script and render into an element of the HTML, for example <div id="root"></div>.',
      'Add libraries or stylesheets by URL in the settings panel, for example a file from a CDN.',
      'Share it: copy a share code or link, or download the result as a single HTML file.',
    ],
    notes: [
      'To use it as an HTML playground, CSS playground or JavaScript playground, write only in that editor. The other two can stay empty, and for JavaScript alone the Console shows the output.',
      'The preview runs in a sandbox. Your code cannot read this app\'s data, cookies or storage, and localStorage and cookies are not available inside it. Scripts, forms, pop-ups and alert() do work.',
      'TypeScript is compiled on this device. Syntax errors stop the run; type errors are underlined in the editor but do not stop it.',
      'JSX and TSX: the script is compiled by the same TypeScript compiler with JSX turned into React.createElement calls (the classic "react" mode). React 18 and ReactDOM are placed in the preview as the globals React and ReactDOM, taken from the copy of React that ships inside this app, so it works offline and nothing is fetched from a CDN. Start with ReactDOM.createRoot(document.getElementById("root")).render(<App />). Hooks are React.useState and so on, or const { useState } = React.',
      'With "Run script as an ES module" on you can also write import { useState } from "react" and import { createRoot } from "react-dom/client": those two names (and "react-dom") are mapped to the built-in copy. Any other package name is not available; import it from a full URL instead.',
      'The live preview uses React\'s development build, which prints warnings and readable errors to the Console. A downloaded or copied HTML file contains the minified production build (about 140 KB), so it runs on its own.',
      'The editor knows React, ReactDOM and JSX tags only loosely (as "any"): the full React type definitions are not bundled, so props and hooks are not type-checked in TSX. Only React itself is built in; other JSX libraries (Preact, Solid) and the newer automatic JSX runtime are not.',
      'Turn on "Run script as an ES module" to use import from a URL and top-level await.',
      'External scripts and stylesheets are loaded from the internet by the preview and need a connection. Only http and https URLs are used.',
      'A share code or link contains the whole playground (HTML, CSS, script, language and resource URLs) compressed into text; in a link it sits after #play= in the address, the part of a URL that browsers never send to a server. Nothing is uploaded, so it works only for someone who opens it in this app. A long playground makes a long link. To open one, paste the code or the whole link into Share, Open.',
      'A downloaded HTML file runs on its own in any browser and can be opened here again for editing.',
      'Your code is saved in this browser as you type and restored next time. The Console keeps the last 500 lines.',
      'Layouts: Columns, Rows or Tabs. Preview width can be set to phone or tablet size to check a responsive design.',
    ],
  },
  keywords: ['codepen', 'jsfiddle', 'sandbox', 'live preview', 'try html', 'scratchpad', 'typescript playground', 'ts playground', 'console', 'share', 'jsx', 'tsx', 'react playground', 'react sandbox', 'try react'],
  view: () => import('./_PlaygroundView'),
  savesState: true,
  aliases: [
    { id: 'html-playground', name: 'HTML playground', keywords: ['html editor', 'html preview', 'try html'] },
    { id: 'css-playground', name: 'CSS playground', keywords: ['css editor', 'css preview', 'try css'] },
    { id: 'javascript-playground', name: 'JavaScript playground', keywords: ['js playground', 'run javascript', 'js console', 'try javascript'] },
    { id: 'react-playground', name: 'React (JSX and TSX) playground', keywords: ['jsx playground', 'tsx playground', 'react sandbox', 'try react', 'react component preview'] },
  ],
});
