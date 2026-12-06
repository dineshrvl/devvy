import { defineTool } from '~/core/types';

export default defineTool({
  id: 'tool-builder', name: 'Tool Builder', category: 'my-tools', icon: 'Hammer',
  description: 'Write your own tool in JavaScript. It runs sandboxed and appears alongside the built-in tools. Import and export tools as JSON files to share them or move them to another device.',
  keywords: ['custom tool', 'create tool', 'script', 'extend', 'plugin', 'import tool', 'export tool', 'share tool'],
  view: () => import('./_BuilderView'),
  help: {
    summary: 'Make a tool of your own by writing a short piece of JavaScript that turns input text into output. The finished tool gets the same screen as the built-in ones (input editor, options panel, output with Copy and Download) and appears in search, in tabs and under My Tools. Use it for a transformation you repeat often and that no built-in tool does.',
    steps: [
      'Choose New tool, then give it a name and a one-sentence description. These are what search finds. Input language and Output language only set the syntax colouring of the two editors.',
      'Write the code in the middle pane. It is the body of a function, so finish with a return statement. Three values are ready to use: input, options and vars (see the notes).',
      'Add options if the tool needs settings. Each has an id (letters, digits, - and _), a label, a kind (Text, Number or Toggle) and a default. Read them in the code as options.id, for example options.width.',
      'Type sample text under Test input. The code runs about a third of a second after you stop typing and the result, or the error, shows under Test output. Changes are saved as you type.',
      'Choose Open tool to use it in its own tab.',
      'To share tools or move them to another device, use the buttons at the top of the Details pane: Export downloads the tool you are editing as a JSON file, "Export all" downloads every tool in one file, and Import reads such a file. The My tools pane in the sidebar has the same Import and Export.',
    ],
    notes: [
      'A small example with a Text option whose id is word: return input.split(\'\\n\').filter((line) => line.includes(options.word)).join(\'\\n\'); It keeps only the lines that contain that word.',
      'input is the text in the tool\'s input editor, as a string, with {{variables}} already replaced by their values.',
      'options is an object with the current value of each option you defined, by id. A Text option gives a string, a Number option a number, a Toggle option true or false. Toggle defaults are written as true or false. In the builder the test run always uses the defaults.',
      'vars is an object of the variables in the active environment, by name, for example vars.baseUrl. Variables marked secret are left out unless you turn on "Use secret variables" for this tool.',
      'What the code may return: a string is shown as it is. Any other value (object, array, number, boolean) is shown as indented JSON. Returning nothing gives an empty output. The value must be convertible to JSON: a function, or an object that refers to itself, causes an error. You can use await and return a promise.',
      'console.log, console.info, console.warn and console.error are captured and shown in a Console part next to the result. A thrown error is shown as the tool\'s error message with the console lines under it.',
      'The code runs in a sandbox, separate from the app: it cannot read or change the app\'s pages, storage, other tabs, your files or any variable it was not given. There is no way to grant file access.',
      'Network access is blocked unless you turn on "Network access" for the tool. With it on, fetch can call http and https addresses; the server must allow requests from web pages (CORS), and the request does not go through the Devvy backend.',
      'A run is stopped after 5 seconds with the message "Stopped: the tool ran longer than 5 seconds". This includes time spent waiting for a network reply.',
      'A tool with no options shows nothing until its input has text. A tool with options runs even on empty input.',
      'Export writes the name, description, languages, options and code. The two permissions are never exported. Import gives every tool a new id and no permissions, even if it had them where it was exported, so an imported tool is added beside your existing ones and never replaces one. After an import the builder opens the first imported tool with a "review before use" notice; when a file held several, pick the others in the list at the top of Details. Read the code of a tool from someone else before running it or turning a permission on.',
      'Import accepts only files made by Export. It rejects a file whose code is over 200,000 characters, and drops options it cannot read. Option kinds other than Text, Number and Toggle become Text.',
      'Tools are stored on this device. Delete cannot be undone, so export a tool you may want back.',
    ],
  },
});
