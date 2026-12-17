# Plugin template

Copy this folder into your own GitHub repository, change `devvy-plugin.json` and the tool, then:

```sh
node marketplace/validate.mjs path/to/your/plugin          # check it
node marketplace/validate.mjs path/to/your/plugin --pack   # make the file to attach to your release
```

The whole flow, from a tool to a listed plugin: [Publish a plugin](../../docs/guide/publish-a-plugin.md).
