import { defineTool } from '~/core/types';

export default defineTool({
  id: 'marketplace', name: 'Marketplace', category: 'my-tools', icon: 'Store',
  description: 'Browse and install free plugins: tools made by other people, published from their own GitHub repositories. An installed plugin\'s tools work like the built-in ones. Free.',
  keywords: ['plugin', 'plugins', 'extension', 'extensions', 'add-on', 'install tool', 'store', 'community tools', 'bring your own tool', 'publish'],
  view: () => import('./_MarketplaceView'),
  help: {
    summary: 'The Marketplace lists plugins: one or more tools packaged by their author and published from the author\'s GitHub repository. Install one and its tools appear in search, tabs, favourites and workflows like the built-in tools, marked "Plugin" with the publisher\'s name. Every plugin here is free.',
    steps: [
      'Browse or search, and open a plugin to read what it does, who publishes it and what it can do on your device.',
      'Choose Install. The app shows what the plugin can do in plain words. A plugin that can use your secret variables or talk to a program on this computer asks you to tick a box first.',
      'Open its tools from the plugin page, from search or from the tools list.',
      'The Installed tab shows what you have. Update appears when the marketplace has a newer version; if the new version can do more than the one you have, the app asks again. Uninstall removes the plugin and its tools.',
    ],
    notes: [
      'What is checked before anything is installed: the list of plugins is signed by Devvy and the app checks the signature; the plugin file must have exactly the size and SHA-256 the signed list records; the file must be a valid plugin that says the same id, version and permissions the list showed.',
      'Scripts in a plugin run in the same sandbox as your own script tools: no access to the app, your files, other tabs or your secret variables. A script can reach the network only when the plugin declares the hosts, and then only those hosts.',
      'A plugin\'s HTTP tools can call only the hosts the plugin declares, and never follow a redirect elsewhere. They can fill in your secret variables only when the plugin declares it and you agreed at install.',
      'A web app tool shows the publisher\'s own page in a locked frame. It is a third-party site: what you type into it goes to that site. The tab says whose page it is.',
      'Plugins that talk to a program on your computer (a localhost address) cannot be installed in the web app: use the desktop app or the VS Code extension.',
      'Updates are never installed by themselves. If a plugin is taken out of the marketplace, or the version you have is withdrawn, the app turns its tools off at the next check and says why.',
      'Privacy: the app downloads the list and the plugin files from the Devvy website, both static files. Nothing about you or what you install is sent. The list is fetched when you open the Marketplace and, if you have a plugin installed, at start (at most every six hours). Stars and download counts come from GitHub when the list is built, not from your device.',
      'Skills (instructions for AI assistants that use Devvy tools) can be listed in a plugin, but this version does not install them yet.',
      'To publish your own plugin, see docs/guide/publish-a-plugin.md. On Enterprise, a company can run its own private marketplace with the same format; add its address under Installed.',
    ],
  },
});
