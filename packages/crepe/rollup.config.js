import { esbuild } from '@milkdown/dev/rollup'
import commonjs from '@rollup/plugin-commonjs'
import json from '@rollup/plugin-json'
import resolve from '@rollup/plugin-node-resolve'

import pkg from './package.json' with { type: 'json' }

const external = [
  ...Object.keys(pkg.dependencies),
  ...Object.keys(pkg.peerDependencies || {}),
  /@milkdown\/kit/,
]

const entry = ['index', 'builder']

const featureEntry = [
  'ai',
  'block-edit',
  'code-mirror',
  'collab',
  'comment',
  'cursor',
  'emoji',
  'frontmatter',
  'image-block',
  'latex',
  'link-tooltip',
  'list-item',
  'mdx',
  'mermaid',
  'placeholder',
  'table',
  'toolbar',
  'top-bar',
]

const llmProviderEntry = ['openai', 'anthropic']

export default () => {
  const jsPlugins = [
    resolve({ browser: true }),
    json(),
    commonjs(),
    esbuild({ target: 'es2018' }),
  ]
  return [
    ...entry.map((name) => ({
      input: `./src/${name}.ts`,
      output: {
        dir: 'lib/esm',
        format: 'esm',
        sourcemap: true,
      },
      external,
      plugins: jsPlugins,
    })),
    ...featureEntry.map((name) => ({
      input: `./src/feature/${name}/index.ts`,
      output: {
        dir: `lib/esm/feature/${name}`,
        format: 'esm',
        sourcemap: true,
      },
      external,
      plugins: jsPlugins,
    })),
    ...llmProviderEntry.map((name) => ({
      input: `./src/llm-providers/${name}/index.ts`,
      output: {
        dir: `lib/esm/llm-providers/${name}`,
        format: 'esm',
        sourcemap: true,
      },
      external,
      plugins: jsPlugins,
    })),
  ]
}
