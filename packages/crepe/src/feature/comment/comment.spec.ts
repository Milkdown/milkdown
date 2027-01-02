import '@testing-library/jest-dom/vitest'
import {
  editorViewCtx,
  remoteOrigin,
  transactionOriginMeta,
} from '@milkdown/kit/core'
import { createAgentSession } from '@milkdown/kit/plugin/agent'
import {
  addCommentThread,
  commentConfig,
  createMemoryCommentStore,
  getActiveCommentThread,
  getCommentThreads,
} from '@milkdown/kit/plugin/comment'
import { TextSelection } from '@milkdown/kit/prose/state'
import { replaceAll } from '@milkdown/kit/utils'
import { describe, expect, test, vi } from 'vitest'
import { nextTick } from 'vue'

import type { CrepeConfig } from '../../core'

import { createCrepe } from '../../__test__/create-crepe'
import { CrepeFeature } from '../../feature'
import { getGroups } from '../toolbar/config'
import { useCommentPopoverAPI } from './index'
import { threadAt } from './view'

async function setup(config: CrepeConfig = {}) {
  const root = document.createElement('div')
  document.body.append(root)
  const crepe = createCrepe({
    root,
    defaultValue: 'one two three',
    ...config,
    features: { [CrepeFeature.Comment]: true, ...config.features },
    featureConfigs: {
      ...config.featureConfigs,
      [CrepeFeature.Comment]: {
        author: { id: 'u1', name: 'Mirone' },
        ...config.featureConfigs?.[CrepeFeature.Comment],
      },
    },
  })
  await crepe.create()
  const { ctx } = crepe.editor
  const view = ctx.get(editorViewCtx)
  const popover = () =>
    root.querySelector<HTMLElement>('.milkdown-comment-popover')!
  const button = (action: string) =>
    popover().querySelector<HTMLButtonElement>(
      `[data-comment-action="${action}"]`
    )
  /// Type `text` in the field of the popover.
  const type = async (text: string) => {
    const field = popover().querySelector('textarea')!
    field.value = text
    field.dispatchEvent(new Event('input'))
    await nextTick()
  }
  const press = async (action: string) => {
    button(action)!.dispatchEvent(new MouseEvent('click', { detail: 0 }))
    await nextTick()
  }
  return {
    crepe,
    ctx,
    view,
    root,
    popover,
    button,
    type,
    press,
    store: ctx.get(commentConfig.key).store,
    api: useCommentPopoverAPI(ctx),
  }
}

/// The range of `text` in the first paragraph.
const rangeOf = (text: string) => {
  const from = 'one two three'.indexOf(text) + 1
  return { from, to: from + text.length }
}

describe('the comment feature', () => {
  test('is off by default', async () => {
    const crepe = createCrepe()
    await crepe.create()
    const { ctx } = crepe.editor
    const keys = getGroups(undefined, ctx).flatMap((group) =>
      group.items.map((item) => item.key)
    )
    expect(keys).not.toContain('comment')
  })

  test('adds a button with a name to the toolbar', async () => {
    const { ctx } = await setup()
    const item = getGroups(undefined, ctx)
      .flatMap((group) => group.items)
      .find((candidate) => candidate.key === 'comment')
    expect(item?.label).toBe('Comment')
  })

  test('the toolbar button opens the popover for the selection', async () => {
    const { ctx, view, popover } = await setup()
    const { from, to } = rangeOf('two')
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to))
    )
    const item = getGroups(undefined, ctx)
      .flatMap((group) => group.items)
      .find((candidate) => candidate.key === 'comment')!
    item.onRun?.(ctx)
    expect(popover().dataset.show).toBe('true')
    expect(popover().querySelector('textarea')).toHaveAttribute(
      'placeholder',
      'Add a comment…'
    )
  })
})

describe('the popover', () => {
  test('adds a thread and stays open on it', async () => {
    const { view, api, popover, button, type, press, store } = await setup()
    const { from, to } = rangeOf('two')
    api.compose(from, to)
    expect(button('submit')).toBeDisabled()

    await type('Why two?')
    await press('submit')

    expect(store.list()).toMatchObject([
      {
        anchor: { quote: { exact: 'two' } },
        comments: [{ body: 'Why two?', author: { name: 'Mirone' } }],
      },
    ])
    const [thread] = store.list()
    expect(getActiveCommentThread(view.state)).toBe(thread!.id)
    expect(popover().dataset.show).toBe('true')
    expect(popover().querySelector('.comment-body')).toHaveTextContent(
      'Why two?'
    )
    expect(popover().querySelector('textarea')).toHaveAttribute(
      'placeholder',
      'Reply…'
    )
    expect(
      view.dom.querySelector('.milkdown-comment-active')
    ).toHaveTextContent('two')
  })

  test('a click on the mark of a thread opens the thread', async () => {
    const { ctx, view, api, popover } = await setup()
    const thread = addCommentThread(ctx, {
      body: 'first',
      range: rangeOf('two'),
    })!
    const click = (pos: number) =>
      view.someProp('handleClick', (handle) =>
        handle(view, pos, new MouseEvent('click'))
      )
    click(rangeOf('three').from + 1)
    expect(popover().dataset.show).not.toBe('true')

    const focus = vi.spyOn(HTMLTextAreaElement.prototype, 'focus')
    click(rangeOf('two').from + 1)
    expect(popover().dataset.show).toBe('true')
    expect(getActiveCommentThread(view.state)).toBe(thread.id)
    // The focus stays in the editor, so the user can change the text.
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(focus).not.toHaveBeenCalled()

    api.close()
    api.open(thread.id)
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(focus).toHaveBeenCalledTimes(1)
    focus.mockRestore()
  })

  test('does not open for a range with no content', async () => {
    const { api, popover } = await setup()
    api.compose(2, 2)
    expect(popover().dataset.show).not.toBe('true')
  })

  test('adds a reply to the open thread', async () => {
    const { ctx, api, popover, type, press, store } = await setup()
    const thread = addCommentThread(ctx, {
      body: 'first',
      range: rangeOf('two'),
    })!
    api.open(thread.id)
    await type('second')
    await press('submit')

    expect(store.list()[0]!.comments.map((item) => item.body)).toEqual([
      'first',
      'second',
    ])
    const bodies = [...popover().querySelectorAll('.comment-body')]
    expect(bodies.map((item) => item.textContent)).toEqual(['first', 'second'])
    expect(popover().querySelector('textarea')).toHaveValue('')
  })

  test('shows a comment that another client adds to the open thread', async () => {
    const { ctx, api, popover, store } = await setup()
    const thread = addCommentThread(ctx, {
      body: 'first',
      range: rangeOf('two'),
    })!
    api.open(thread.id)
    store.addComment(thread.id, {
      id: 'remote',
      author: { id: 'agent', name: 'AI', kind: 'agent' },
      body: 'from the agent',
      createdAt: 2,
    })
    await nextTick()
    const items = [...popover().querySelectorAll('.comment-item')]
    expect(items).toHaveLength(2)
    expect(items[1]).toHaveAttribute('data-author-kind', 'agent')
    expect(items[1]!.querySelector('.comment-author-icon')).not.toBeNull()
  })

  test('shows the text of a comment as text, not as HTML', async () => {
    const { ctx, api, popover } = await setup()
    const body = '<img src=x onerror=alert(1)>'
    const thread = addCommentThread(ctx, { body, range: rangeOf('two') })!
    api.open(thread.id)
    await nextTick()
    expect(popover().querySelector('.comment-body')!.textContent).toBe(body)
    expect(popover().querySelector('img')).toBeNull()
  })

  test('resolves the thread, closes, and removes the mark', async () => {
    const { ctx, view, api, popover, press, store } = await setup()
    const thread = addCommentThread(ctx, {
      body: 'first',
      range: rangeOf('two'),
    })!
    api.open(thread.id)
    await nextTick()
    await press('resolve')

    expect(store.list()[0]!.resolved).toBe(true)
    expect(popover().dataset.show).toBe('false')
    expect(getActiveCommentThread(view.state)).toBeNull()
    expect(view.dom.querySelector('.milkdown-comment')).toBeNull()
  })

  test('opens a resolved thread again', async () => {
    const { ctx, view, popover, button, press, store } = await setup({
      featureConfigs: { [CrepeFeature.Comment]: { showResolved: true } },
    })
    const thread = addCommentThread(ctx, {
      body: 'first',
      range: rangeOf('two'),
    })!
    store.setResolved(thread.id, true)
    view.someProp('handleClick', (handle) =>
      handle(view, rangeOf('two').from + 1, new MouseEvent('click'))
    )
    await nextTick()
    expect(popover().dataset.show).toBe('true')
    expect(popover().querySelector('.comment-body')).toHaveTextContent('first')
    expect(button('resolve')).toBeNull()
    expect(button('reopen')).toHaveTextContent('Reopen')

    await press('reopen')
    expect(store.list()[0]!.resolved).toBe(false)
    expect(popover().dataset.show).toBe('true')
    expect(button('resolve')).not.toBeNull()
  })

  test('puts the new thread on the selected text after a change before it', async () => {
    const { view, api, popover, type, press, store } = await setup()
    const { from, to } = rangeOf('two')
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to))
    )
    api.compose(from, to)
    await type('Why two?')
    // For example a peer types above the selection.
    view.dispatch(view.state.tr.insertText('zero ', 1))
    expect(popover().dataset.show).toBe('true')
    expect(popover().querySelector('textarea')).toHaveValue('Why two?')

    await press('submit')
    expect(store.list()[0]!.anchor.quote.exact).toBe('two')
    expect(getCommentThreads(view.state)[0]!.range).toEqual({
      from: from + 5,
      to: to + 5,
    })
  })

  test('stays open when the document changes and the selection is at another place', async () => {
    const { ctx, view, api, popover } = await setup()
    const thread = addCommentThread(ctx, {
      body: 'first',
      range: rangeOf('three'),
    })!
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 2))
    )
    api.open(thread.id)
    // For example a peer types at the start: the selection gets other
    // positions, but the user did not move it.
    view.dispatch(view.state.tr.insertText('zero ', 1))
    expect(popover().dataset.show).toBe('true')

    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 3))
    )
    expect(popover().dataset.show).toBe('false')
  })

  test('keeps the new thread on its text when a peer changes the text on both sides', async () => {
    const { view, api, popover, type, press, store } = await setup()
    const { from, to } = rangeOf('two')
    api.compose(from, to)
    await type('Why two?')
    const { schema } = view.state
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [schema.text('ONE two THREE')]),
    ])
    // A collaboration binding replaces the full document.
    view.dispatch(
      view.state.tr
        .replaceWith(0, view.state.doc.content.size, doc.content)
        .setMeta(transactionOriginMeta, remoteOrigin)
    )
    expect(popover().dataset.show).toBe('true')
    await press('submit')
    expect(store.list()[0]!.anchor.quote).toMatchObject({
      exact: 'two',
      prefix: 'ONE ',
    })
  })

  test('keeps the new thread on its text when the host replaces the document', async () => {
    const { crepe, api, popover, press, type, store } = await setup()
    const { from, to } = rangeOf('two')
    api.compose(from, to)
    await type('Why two?')
    crepe.editor.action(replaceAll('ONE two three'))
    expect(popover().dataset.show).toBe('true')
    await press('submit')
    expect(store.list()[0]!.anchor.quote.exact).toBe('two')
  })

  test('keeps the new thread when a peer changes the text in its range', async () => {
    const { view, api, popover, press, type, store } = await setup()
    const { from, to } = rangeOf('two')
    api.compose(from, to)
    await type('Why two?')
    const { schema } = view.state
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [schema.text('one tXwo three')]),
    ])
    view.dispatch(
      view.state.tr
        .replaceWith(0, view.state.doc.content.size, doc.content)
        .setMeta(transactionOriginMeta, remoteOrigin)
    )
    expect(popover().dataset.show).toBe('true')
    await press('submit')
    expect(store.list()[0]!.anchor.quote.exact).toBe('tXwo')
  })

  test('closes when the text for the new thread is deleted', async () => {
    const { view, api, popover } = await setup()
    const { from, to } = rangeOf('two')
    api.compose(from, to)
    view.dispatch(view.state.tr.delete(from, to))
    expect(popover().dataset.show).toBe('false')
  })

  test('closes on Escape and on cancel, and adds no thread', async () => {
    const { api, popover, press, button, store } = await setup()
    const { from, to } = rangeOf('two')
    api.compose(from, to)
    const escape = () =>
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    popover().querySelector('textarea')!.dispatchEvent(escape())
    expect(popover().dataset.show).toBe('false')

    // The key also closes the popover from a button in it.
    api.compose(from, to)
    button('cancel')!.dispatchEvent(escape())
    expect(popover().dataset.show).toBe('false')

    api.compose(from, to)
    await press('cancel')
    expect(popover().dataset.show).toBe('false')
    expect(store.list()).toEqual([])
  })

  test('closes when the selection moves out of the range', async () => {
    const { ctx, view, api, popover } = await setup()
    const thread = addCommentThread(ctx, {
      body: 'first',
      range: rangeOf('two'),
    })!
    api.open(thread.id)
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, rangeOf('two').from + 1)
      )
    )
    expect(popover().dataset.show).toBe('true')

    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1))
    )
    expect(popover().dataset.show).toBe('false')
  })

  test('closes when the content of the thread is deleted', async () => {
    const { ctx, view, api, popover } = await setup()
    const thread = addCommentThread(ctx, {
      body: 'first',
      range: rangeOf('two'),
    })!
    api.open(thread.id)
    const { from, to } = rangeOf('two')
    view.dispatch(view.state.tr.delete(from, to))
    expect(getCommentThreads(view.state)[0]!.range).toBeNull()
    expect(popover().dataset.show).toBe('false')
  })

  test('works in a read-only editor', async () => {
    const { crepe, api, type, press, store } = await setup()
    crepe.setReadonly(true)
    const { from, to } = rangeOf('two')
    api.compose(from, to)
    await type('note')
    await press('submit')
    expect(store.list()).toHaveLength(1)
  })

  test('uses the store and the options of the config', async () => {
    const store = createMemoryCommentStore()
    const { ctx, view } = await setup({
      featureConfigs: {
        [CrepeFeature.Comment]: { store, showResolved: true },
      },
    })
    const thread = addCommentThread(ctx, {
      body: 'first',
      range: rangeOf('two'),
    })!
    store.setResolved(thread.id, true)
    expect(ctx.get(commentConfig.key).store).toBe(store)
    expect(view.dom.querySelector('.milkdown-comment-resolved')).not.toBeNull()
  })

  test('words the popover by the locale', async () => {
    const { crepe, api, popover, button } = await setup()
    const { from, to } = rangeOf('two')
    api.compose(from, to)
    crepe.setLocale({ 'comment.add': 'Add note' })
    await nextTick()
    expect(button('submit')).toHaveTextContent('Add note')
    expect(popover().querySelector('textarea')).toHaveAttribute(
      'aria-label',
      'Add note'
    )
  })
})

describe('threadAt', () => {
  test('gives the thread with the smallest range, and no resolved thread', async () => {
    const { ctx, view, store } = await setup()
    const wide = addCommentThread(ctx, {
      body: 'a',
      range: rangeOf('one two'),
    })!
    const narrow = addCommentThread(ctx, { body: 'b', range: rangeOf('two') })!
    const pos = rangeOf('two').from + 1
    expect(threadAt(view.state, pos, false)?.thread.id).toBe(narrow.id)

    store.setResolved(narrow.id, true)
    expect(threadAt(view.state, pos, false)?.thread.id).toBe(wide.id)
    expect(threadAt(view.state, pos, true)?.thread.id).toBe(narrow.id)
    expect(
      threadAt(view.state, rangeOf('three').from + 1, false)
    ).toBeUndefined()
  })
})

describe('with the AI feature', () => {
  const withAI = (
    provider = vi.fn(async function* () {
      yield 'TWO'
    })
  ) =>
    setup({
      features: { [CrepeFeature.AI]: true },
      featureConfigs: { [CrepeFeature.AI]: { provider } },
    }).then((result) => ({ ...result, provider }))

  test('has no button for the AI without the AI feature', async () => {
    const { ctx, api, button } = await setup()
    const thread = addCommentThread(ctx, {
      body: 'first',
      range: rangeOf('two'),
    })!
    api.open(thread.id)
    await nextTick()
    expect(button('ask-ai')).toBeNull()
  })

  test('sends the comments of the thread to the AI, for the range of the thread', async () => {
    const { ctx, api, popover, button, press, provider, store } = await withAI()
    const thread = addCommentThread(ctx, {
      body: 'Write this in capital letters.',
      range: rangeOf('two'),
    })!
    store.addComment(thread.id, {
      id: 'c2',
      author: { id: 'u2', name: 'Other' },
      body: 'And keep it short.',
      createdAt: 2,
    })
    api.open(thread.id)
    await nextTick()
    expect(button('ask-ai')).toHaveTextContent('Ask AI')

    await press('ask-ai')
    expect(popover().dataset.show).toBe('false')
    await vi.waitFor(() => expect(provider).toHaveBeenCalledTimes(1))
    const [context] = provider.mock.calls[0] as unknown as [
      { instruction: string; selection: string },
    ]
    expect(context.instruction).toBe(
      'Write this in capital letters.\n\nAnd keep it short.'
    )
    expect(context.selection.trim()).toBe('two')
    // The thread stays open for the user to resolve.
    expect(store.list()[0]!.resolved).toBe(false)

    // The AI does not take a second request now, so the popover stays.
    api.open(thread.id)
    await nextTick()
    await press('ask-ai')
    expect(popover().dataset.show).toBe('true')
    expect(provider).toHaveBeenCalledTimes(1)
  })

  test('does not start an agent session when the callback of the host returns a promise', async () => {
    const { crepe } = await setup({
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          // The type does not allow a promise, but a host can return one.
          agent: { buildTools: (async () => {}) as () => void },
        },
      },
    })
    expect(() =>
      crepe.editor.action(createAgentSession({ mode: 'direct' }))
    ).toThrow()
  })

  test('gives the comment tools to an agent session, after the tools of the host', async () => {
    const { crepe, store } = await setup({
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          agent: {
            buildTools: (builder) => {
              builder.add({
                name: 'host_tool',
                description: 'A tool of the host.',
                inputSchema: { type: 'object' },
                readOnly: true,
                run: () => ({ ok: true, content: 'ok' }),
              })
            },
          },
        },
        [CrepeFeature.Comment]: {
          agentAuthor: { id: 'bot', name: 'Helper', kind: 'agent' },
        },
      },
    })
    const session = crepe.editor.action(createAgentSession({ mode: 'direct' }))
    const names = session.tools.map((tool) => tool.name)
    expect(names.slice(-5)).toEqual([
      'host_tool',
      'list_comments',
      'add_comment',
      'reply_comment',
      'resolve_comment',
    ])

    const outline = await session.call('get_outline', {})
    const ref = /\[(b\d+)\]/.exec(outline.ok ? outline.content : '')![1]
    const result = await session.call('add_comment', {
      block: ref,
      text: 'two',
      body: 'note',
    })
    expect(result.ok).toBe(true)
    expect(store.list()[0]!.comments[0]!.author.name).toBe('Helper')
    session.dispose()
  })

  test('keeps the comment tools out of a session with agentTools: false', async () => {
    const { crepe } = await setup({
      features: { [CrepeFeature.AI]: true },
      featureConfigs: { [CrepeFeature.Comment]: { agentTools: false } },
    })
    const session = crepe.editor.action(createAgentSession({ mode: 'direct' }))
    expect(session.tools.map((tool) => tool.name)).not.toContain('add_comment')
    session.dispose()
  })
})
