import type { Ctx } from '@milkdown/ctx'

import { Editor } from '@milkdown/core'
import { ErrorCode, MilkdownError } from '@milkdown/exception'
import { expect, test } from 'vitest'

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

function expectErrorCode(fn: () => unknown, code: ErrorCode) {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(MilkdownError)
    expect((error as MilkdownError).code).toBe(code)
    return
  }
  throw new Error(`Expected error with code ${code}`)
}

test('run calls the command in the only editor', async () => {
  const { calls, commands } = makeCommands()
  const editor = await createEditor(commands)

  for (const command of commands) {
    expect(command.run()).toBe(true)
  }
  expect(calls).toEqual([editor.ctx, editor.ctx])
})

test('run throws when no editor uses the plugin', () => {
  const { commands } = makeCommands()
  for (const command of commands) {
    expectErrorCode(() => command.run(), ErrorCode.callCommandBeforeEditorView)
  }
})

test('run calls the command in the editor that loaded last', async () => {
  const { calls, commands } = makeCommands()
  await createEditor(commands)
  const second = await createEditor(commands)

  for (const command of commands) {
    expect(command.run()).toBe(true)
  }
  expect(calls).toEqual([second.ctx, second.ctx])
})

test('run uses the remaining editor after one editor is destroyed', async () => {
  const { calls, commands } = makeCommands()
  const first = await createEditor(commands)
  const second = await createEditor(commands)

  await second.destroy()

  for (const command of commands) {
    expect(command.run()).toBe(true)
  }
  expect(calls).toEqual([first.ctx, first.ctx])

  await first.destroy()

  for (const command of commands) {
    expectErrorCode(() => command.run(), ErrorCode.callCommandBeforeEditorView)
  }
})

test('run calls the command in an editor that loaded again', async () => {
  const { calls, commands } = makeCommands()
  const first = await createEditor(commands)
  const second = await createEditor(commands)

  await first.destroy()
  await first.create()

  for (const command of commands) {
    expect(command.run()).toBe(true)
  }
  expect(calls).toEqual([first.ctx, first.ctx])

  await first.destroy()

  for (const command of commands) {
    expect(command.run()).toBe(true)
  }
  expect(calls.slice(2)).toEqual([second.ctx, second.ctx])
})

test('run calls the command in an editor that loaded again after a second use', async () => {
  const { calls, commands } = makeCommands()
  const first = await createEditor(commands)
  await createEditor(commands)

  // A second `use` of a loaded plugin drops its cleanup, so the ctx of the
  // first editor stays in the plugin when the editor is destroyed.
  first.use([...commands])
  await first.destroy()
  await first.create()

  for (const command of commands) {
    expect(command.run()).toBe(true)
  }
  expect(calls).toEqual([first.ctx, first.ctx])
})

test('run does not use an editor that is destroyed after a second use', async () => {
  const { calls, commands } = makeCommands()
  const first = await createEditor(commands)
  const second = await createEditor(commands)

  // The second `use` drops the cleanup, so the destroy does not remove the
  // ctx of the second editor from the plugin.
  second.use([...commands])
  await second.destroy()

  for (const command of commands) {
    expect(command.run()).toBe(true)
  }
  expect(calls).toEqual([first.ctx, first.ctx])

  first.use([...commands])
  await first.destroy()

  for (const command of commands) {
    expectErrorCode(() => command.run(), ErrorCode.callCommandBeforeEditorView)
  }
})
