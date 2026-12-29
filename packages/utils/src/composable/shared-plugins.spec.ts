import type { MilkdownPlugin } from '@milkdown/ctx'

import { Editor, prosePluginsCtx } from '@milkdown/core'
import { InputRule } from '@milkdown/prose/inputrules'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { expect, test } from 'vitest'

import { $command, $commandAsync } from './$command'
import { $inputRule, $inputRuleAsync } from './$input-rule'
import { $nodeAsync } from './$node'
import { $pasteRule, $pasteRuleAsync } from './$paste-rule'
import { $prose, $proseAsync } from './$prose'
import { $shortcut, $shortcutAsync } from './$shortcut'
import { $view, $viewAsync } from './$view'
import { $nodeSchema } from './composed/$node-schema'
import { $useKeymap } from './composed/$use-keymap'

const markdown = {
  parseMarkdown: { match: () => false, runner: () => {} },
  toMarkdown: { match: () => false, runner: () => {} },
}

function makePlugins() {
  const doc = $nodeSchema('doc', () => ({
    content: 'paragraph*',
    parseMarkdown: {
      match: ({ type }) => type === 'root',
      runner: (state, node, type) => {
        state.injectRoot(node, type)
      },
    },
    toMarkdown: markdown.toMarkdown,
  }))
  const text = $nodeSchema('text', () => markdown)
  const paragraph = $nodeAsync('paragraph', async () => ({
    content: 'text*',
    toDOM: () => ['p', 0],
    ...markdown,
  }))

  const nodeView = () => ({ dom: document.createElement('p') })
  const rule = () => new InputRule(/a$/, 'b')
  const pasteRule = () => ({ run: <T>(slice: T) => slice })
  const keymap = $useKeymap('test', {
    Test: { shortcuts: 'Mod-j', command: () => () => true },
  })

  return {
    paragraph,
    all: [
      doc,
      text,
      paragraph,
      keymap,
      $command('Sync', () => () => () => true),
      $commandAsync('Async', async () => () => () => true),
      $inputRule(rule),
      $inputRuleAsync(async () => rule()),
      $pasteRule(pasteRule),
      $pasteRuleAsync(async () => pasteRule()),
      $shortcut(() => ({ 'Mod-k': () => true })),
      $shortcutAsync(async () => ({ 'Mod-l': () => true })),
      $prose(() => new Plugin({})),
      $proseAsync(async () => new Plugin({})),
      $view(paragraph, () => nodeView),
      $viewAsync(paragraph, async () => nodeView),
    ].flat() as MilkdownPlugin[],
  }
}

test('an editor does not write to the plugin objects', async () => {
  const { all } = makePlugins()
  const before = all.map((plugin) => Object.entries(plugin))

  const editor = await Editor.make().use(all).create()

  expect(all.map((plugin) => Object.entries(plugin))).toEqual(before)
  await editor.destroy()
})

test('the type of a view is set before an editor loads the plugin', () => {
  const { paragraph } = makePlugins()
  const view = () => ({ dom: document.createElement('p') })

  expect($view(paragraph, () => view).type).toBe(paragraph)
  expect($viewAsync(paragraph, async () => view).type).toBe(paragraph)
})

test.each([
  ['$prose', (create: () => Plugin) => $prose(create)],
  ['$proseAsync', (create: () => Plugin) => $proseAsync(async () => create())],
])('%s removes the plugin of its own editor', async (_, make) => {
  const key = new PluginKey('TEST')
  const prose = make(() => new Plugin({ key }))
  const plugins = [...makePlugins().all, prose]
  const first = await Editor.make().use(plugins).create()
  const second = await Editor.make().use(plugins).create()
  const count = (editor: Editor) =>
    editor.ctx.get(prosePluginsCtx).filter((x) => x.spec.key === key).length

  expect([count(first), count(second)]).toEqual([1, 1])
  await first.remove(prose)
  expect([count(first), count(second)]).toEqual([0, 1])
  await second.destroy()
  await first.destroy()
})
