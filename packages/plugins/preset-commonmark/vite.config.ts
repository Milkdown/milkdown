import { pluginViteConfig } from '@milkdown/dev/vite'

export default pluginViteConfig(import.meta.url, {
  // The build keeps a dependency out of the bundle by its name, which does
  // not cover a subpath of it.
  external: [/^mdast-util-to-markdown-cjk-friendly\//],
})
