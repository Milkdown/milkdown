import type { Ctx } from '@milkdown/ctx'

import { Editor } from '@milkdown/core'
import { expect, test } from 'vitest'

import { callCommand } from '../macro'
import { $command, $commandAsync } from './$command'
import { $nodeSchema } from './composed/$node-schema'

// Each editor gets its own schema plugins. Only the command plugins are
// shared between editors.
function makeSchema() {
  const docSchema = $nodeSchema('doc', () => ({
    content: 'block*',
    parseMarkdown: {
      match: ({ type }) => type === 'root',
      runner: (state, node, type) => {
        state.injectRoot(node, type)
      },
    },
    toMarkdown: {
      match: (node) => node.type.name === 'doc',
      runner: () => {},
    },
  }))

  const textSchema = $nodeSchema('text', () => ({
    group: 'inline',
    parseMarkdown: {
      match: ({ type }) => type === 'text',
      runner: () => {},
    },
    toMarkdown: {
      match: (node) => node.type.name === 'text',
      runner: () => {},
    },
  }))

  const paragraphSchema = $nodeSchema('paragraph', () => ({
    content: 'inline*',
    group: 'block',
    parseDOM: [{ tag: 'p' }],
    toDOM: () => ['p', 0],
    parseMarkdown: {
      match: (node) => node.type === 'paragraph',
      runner: () => {},
    },
    toMarkdown: {
      match: (node) => node.type.name === 'paragraph',
      runner: () => {},
    },
  }))

  return [docSchema, textSchema, paragraphSchema].flat()
}

function makeCommands() {
  const calls: Ctx[] = []
  const sync = $command('SyncCommand', (ctx) => () => () => {
    calls.push(ctx)
    return true
  })
  const async = $commandAsync('AsyncCommand', async (ctx) => () => () => {
    calls.push(ctx)
    return true
  })
  return { calls, commands: [sync, async] as const }
}

function createEditor(plugins: ReturnType<typeof makeCommands>['commands']) {
  return Editor.make()
    .use(makeSchema())
    .use([...plugins])
    .create()
}

test('the key is set before an editor loads the plugin', () => {
  const { commands } = makeCommands()
  for (const command of commands) {
    expect(command.key.name).toBe(
      command === commands[0] ? 'SyncCommand' : 'AsyncCommand'
    )
  }
})

test('an editor loads the plugin and calls the command', async () => {
  const { calls, commands } = makeCommands()
  const editor = await createEditor(commands)

  for (const command of commands) {
    expect(editor.action(callCommand(command.key))).toBe(true)
  }
  expect(calls).toEqual([editor.ctx, editor.ctx])
})

test('each editor calls the command in its own ctx', async () => {
  const { calls, commands } = makeCommands()
  const first = await createEditor(commands)
  const second = await createEditor(commands)

  for (const command of commands) {
    expect(first.action(callCommand(command.key))).toBe(true)
    expect(second.action(callCommand(command.key))).toBe(true)
  }
  expect(calls).toEqual([first.ctx, second.ctx, first.ctx, second.ctx])
})
