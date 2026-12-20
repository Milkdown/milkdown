import type { Ctx } from '@milkdown/ctx'

import { Editor } from '@milkdown/core'
import { ErrorCode, MilkdownError } from '@milkdown/exception'
import { expect, test } from 'vitest'

import { $command, $commandAsync } from './$command'
import { $nodeSchema } from './composed/$node-schema'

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
    .use([docSchema, textSchema, paragraphSchema].flat())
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
