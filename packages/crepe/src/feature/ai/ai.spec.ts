import type { Ctx } from '@milkdown/kit/ctx'
import type { EditorState } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

import {
  commandsCtx,
  editorViewCtx,
  remoteOrigin,
  transactionOriginMeta,
} from '@milkdown/kit/core'
import {
  acceptAllDiffsCmd,
  acceptDiffChunkCmd,
  acceptDiffRangeCmd,
  clearDiffReviewCmd,
  diffPluginKey,
  getPendingChanges,
  rejectDiffChunkCmd,
  rejectDiffRangeCmd,
  startDiffReviewCmd,
} from '@milkdown/kit/plugin/diff'
import {
  endStreamingCmd,
  pushChunkCmd,
  startStreamingCmd,
  streamingPluginKey,
} from '@milkdown/kit/plugin/streaming'
import { Plugin, TextSelection } from '@milkdown/kit/prose/state'
import { $ctx, $prose, callCommand } from '@milkdown/kit/utils'
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vitest'
import { nextTick } from 'vue'

import type { AIProviderConfigValue } from './index'
import type {
  AIAbortReason,
  AIFeatureConfig,
  AIPromptContext,
  AIProvider,
} from './types'

import { Crepe, useCrepeFeatures } from '../../core'
import { CrepeFeature } from '../index'
import { mathInlineId } from '../latex/constants'
import {
  abortAICmd,
  aiProviderConfig,
  aiSessionCtx,
  runAICmd,
} from './commands'
// Imported through the package's public entry on purpose: these are the
// helpers a host with its own toolbar gets, so the tests exercise the same
// path a consumer does rather than the internal modules.
import { useAIInstructionTooltipAPI, useAIProviderConfig } from './index'
// The slice objects stay internal. The import here only asserts that the
// name-based helpers land on the instance the feature registers.
import { aiInstructionTooltipAPI } from './instruction-tooltip'

function waitForAsync() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0))
}

async function flushStream() {
  // Streaming dispatches are scheduled across microtasks; a few ticks
  // are enough for the simulated provider to drain.
  for (let i = 0; i < 5; i++) await waitForAsync()
}

function dispatchKeyDown(
  view: EditorView,
  key: string,
  modifiers: { metaKey?: boolean; ctrlKey?: boolean } = {}
): boolean {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...modifiers,
  })
  // Visit the `handleKeyDown` of every plugin until one claims the
  // event. An `undefined` return keeps `someProp` looking. A `true`
  // return short-circuits, which counts as handled.
  return (
    view.someProp('handleKeyDown', (handler) =>
      handler(view, event) ? true : undefined
    ) === true
  )
}

describe('AI streaming inline markdown', () => {
  // Regression: replace-selection / insert-at-cursor flushes used to
  // insert the buffer's first line as a plain text node, which left
  // markdown syntax like **bold** and [link](url) visible in the
  // document. The fix in plugin-streaming/flush.ts parses the first
  // line as inline markdown so marks/links survive into the doc tree.
  test('first line preserves strong and link marks across a paragraph break', async () => {
    const crepe = new Crepe({
      defaultValue: 'pre',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield '**bold** and [a](https://example.com).\n\nSecond block.'
          },
          mode: 'direct',
        },
      },
    })
    await crepe.create()
    try {
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await flushStream()

      const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx))
      const docText = view.state.doc.textContent
      expect(docText).not.toContain('**')
      expect(docText).not.toContain('](')

      let foundStrong = false
      let foundLink = false
      view.state.doc.descendants((node) => {
        if (node.marks.some((m) => m.type.name === 'strong')) foundStrong = true
        if (node.marks.some((m) => m.type.name === 'link')) foundLink = true
      })
      expect(foundStrong).toBe(true)
      expect(foundLink).toBe(true)
    } finally {
      await crepe.destroy()
    }
  })

  test('single-line response parses inline marks instead of raw text', async () => {
    const crepe = new Crepe({
      defaultValue: 'pre',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield '**bold** and [a](https://example.com)'
          },
          mode: 'direct',
        },
      },
    })
    await crepe.create()
    try {
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await flushStream()

      const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx))
      const docText = view.state.doc.textContent
      expect(docText).not.toContain('**')
      expect(docText).not.toContain('](')
    } finally {
      await crepe.destroy()
    }
  })

  test('block markers survive even when the line also has inline marks', async () => {
    // `# **bold**` parses as `heading(strong('bold'))`. Extracting
    // the heading's content would lose the `# ` and rewrite the
    // streamed text. The mid-paragraph insert should keep the
    // literal characters as plain text.
    const crepe = new Crepe({
      defaultValue: 'pre',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield '# **bold**'
          },
          mode: 'direct',
        },
      },
    })
    await crepe.create()
    try {
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await flushStream()

      const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx))
      const docText = view.state.doc.textContent
      expect(docText).toContain('# **bold**')
    } finally {
      await crepe.destroy()
    }
  })

  test('leading whitespace before inline marks is preserved', async () => {
    // CommonMark would strip the leading space when wrapping the line
    // in a paragraph; without explicit whitespace preservation the
    // streamed token would collide with the preceding character once
    // inserted mid-paragraph.
    const crepe = new Crepe({
      defaultValue: 'pre',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield ' **bold**'
          },
          mode: 'direct',
        },
      },
    })
    await crepe.create()
    try {
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await flushStream()

      const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx))
      const docText = view.state.doc.textContent
      expect(docText).toContain(' bold')
      expect(docText).not.toContain('prebold')

      let foundStrong = false
      view.state.doc.descendants((node) => {
        if (node.marks.some((m) => m.type.name === 'strong')) foundStrong = true
      })
      expect(foundStrong).toBe(true)
    } finally {
      await crepe.destroy()
    }
  })

  test('inline math survives streaming through the real remark pipeline', async () => {
    // The latex feature is on by default and parses `$...$` through
    // remark-math. In plugin-streaming `$` is no unconditional fast-path
    // token, because math detection needs a math node in the schema.
    // This test pins the whole chain end to end.
    const crepe = new Crepe({
      defaultValue: 'pre',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'The formula $a^2 + b^2 = c^2$ holds.'
          },
          mode: 'direct',
        },
      },
    })
    await crepe.create()
    try {
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await flushStream()

      const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx))
      expect(view.state.doc.textContent).not.toContain('$')

      const values: string[] = []
      view.state.doc.descendants((node) => {
        if (node.type.name === mathInlineId)
          values.push(node.attrs.value as string)
      })
      expect(values).toEqual(['a^2 + b^2 = c^2'])
    } finally {
      await crepe.destroy()
    }
  })

  test('two-dollar prose streams in literally instead of becoming math', async () => {
    // remark-math (default `singleDollarTextMath`) would greedily pair
    // `$5 ... $10` into one inlineMath node, destroying the sentence
    // into an uneditable atom mid-stream. The streaming fast path must
    // keep such prose literal.
    const crepe = new Crepe({
      defaultValue: 'pre',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'It costs $5 and I paid $10.'
          },
          mode: 'direct',
        },
      },
    })
    await crepe.create()
    try {
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await flushStream()

      const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx))
      expect(view.state.doc.textContent).toContain('$5 and I paid $10.')

      let mathCount = 0
      view.state.doc.descendants((node) => {
        if (node.type.name === mathInlineId) mathCount++
      })
      expect(mathCount).toBe(0)
    } finally {
      await crepe.destroy()
    }
  })

  // Regression: when the AI replaces the *whole inline content* of a
  // paragraph at non-zero depth with multi-block content, the slice
  // has openEnd:0 but `to` is at depth 1. ProseMirror's reconciliation
  // of that depth mismatch used to drop the next sibling block.
  // `applySplitBlock` now extends `to` past the parent close so the
  // boundary matches the slice's openEnd. This test pins that
  // behavior so future refactors don't reintroduce the drop.
  test('multi-block replace covering whole paragraph keeps the next sibling', async () => {
    const crepe = new Crepe({
      defaultValue: 'first\n\nmiddle\n\nlast',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'replaced inline.\n\nNew block.'
          },
          mode: 'direct',
        },
      },
    })
    await crepe.create()
    try {
      // Programmatically select the entire inline content of the
      // "middle" paragraph (avoids platform-specific Shift+End
      // behavior that affected the e2e test).
      crepe.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx)
        const doc = view.state.doc
        let from = -1
        let to = -1
        doc.descendants((node, pos) => {
          if (node.type.name === 'paragraph' && node.textContent === 'middle') {
            from = pos + 1
            to = pos + 1 + node.content.size
            return false
          }
          return true
        })
        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(doc, from, to))
        )
      })

      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await flushStream()

      const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx))
      const docText = view.state.doc.textContent
      expect(docText).toContain('first')
      expect(docText).toContain('replaced inline.')
      expect(docText).toContain('New block.')
      expect(docText).toContain('last')
      expect(docText).not.toContain('middle')
    } finally {
      await crepe.destroy()
    }
  })
})

describe('AI diff review handoff', () => {
  test('an output with no change starts no review and clears AI ownership', async () => {
    // The output is the same as the selected text.
    const provider = vi.fn(async function* () {
      yield 'hello'
    })
    const crepe = new Crepe({
      defaultValue: 'hello',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: { [CrepeFeature.AI]: { provider } },
    })
    await crepe.create()
    try {
      crepe.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx)
        const doc = view.state.doc
        const paragraph = doc.firstChild!
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(doc, 1, 1 + paragraph.content.size)
          )
        )
      })

      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await flushStream()
      // The handoff ran, so the checks below are not the default state.
      expect(provider).toHaveBeenCalledOnce()

      const view = crepe.editor.ctx.get(editorViewCtx)
      expect(streamingPluginKey.getState(view.state)?.active).toBeFalsy()
      expect(diffPluginKey.getState(view.state)?.active).toBeFalsy()
      expect(crepe.editor.ctx.get(aiSessionCtx.key).diffOwnedByAI).toBe(false)

      // A review that host code starts next is not AI-owned.
      crepe.editor.action((ctx) => {
        ctx.get(commandsCtx).call(startDiffReviewCmd.key, 'goodbye')
      })
      expect(diffPluginKey.getState(view.state)?.active).toBe(true)
      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(false)
    } finally {
      await crepe.destroy()
    }
  })
})

describe('AI onError', () => {
  test('provider error triggers onError with aiProviderError code', async () => {
    const onError = vi.fn()

    const crepe = new Crepe({
      features: {
        [CrepeFeature.AI]: true,
      },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'partial'
            throw new Error('network failure')
          },
          onError,
          mode: 'direct',
        },
      },
    })
    await crepe.create()
    try {
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'test' }))
      await waitForAsync()

      expect(onError).toHaveBeenCalledOnce()
      const error = onError.mock.calls[0]![0]
      expect(error.code).toBe('aiProviderError')
      expect(error.message).toContain('network failure')
      expect(error.cause).toBeInstanceOf(Error)
    } finally {
      await crepe.destroy()
    }
  })

  test('buildContext error triggers onError with aiBuildContextError code', async () => {
    const onError = vi.fn()

    const crepe = new Crepe({
      features: {
        [CrepeFeature.AI]: true,
      },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'hello'
          },
          buildContext: () => {
            throw new Error('context build failed')
          },
          onError,
          mode: 'direct',
        },
      },
    })
    await crepe.create()
    try {
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'test' }))
      await waitForAsync()

      expect(onError).toHaveBeenCalledOnce()
      const error = onError.mock.calls[0]![0]
      expect(error.code).toBe('aiBuildContextError')
      expect(error.message).toContain('context build failed')
      expect(error.cause).toBeInstanceOf(Error)
    } finally {
      await crepe.destroy()
    }
  })
})

describe('AI prompt context selection', () => {
  // Regression: inline-only selections (e.g. selecting "bold" inside a
  // single paragraph) used to fall through to `doc.textBetween` because
  // `topNodeType.createAndFill` rejects inline content. That stripped
  // marks before the selection ever reached the provider, so a single-
  // paragraph translate would lose bold/italic/link formatting.
  test('inline-only selection preserves marks in promptContext.selection', async () => {
    const provider = vi.fn(async function* () {
      yield 'unused'
    })
    const crepe = new Crepe({
      defaultValue: '**bold** and *italic* text',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: { provider, mode: 'direct' },
      },
    })
    await crepe.create()
    try {
      crepe.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx)
        const doc = view.state.doc
        let from = -1
        let to = -1
        doc.descendants((node, pos) => {
          if (node.type.name === 'paragraph') {
            from = pos + 1
            to = pos + 1 + node.content.size
            return false
          }
          return true
        })
        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(doc, from, to))
        )
      })

      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await waitForAsync()

      expect(provider).toHaveBeenCalled()
      const [promptContext] = provider.mock.calls[0] as unknown as [
        AIPromptContext,
      ]
      expect(promptContext.selection).toContain('**bold**')
      expect(promptContext.selection).toContain('*italic*')
    } finally {
      await crepe.destroy()
    }
  })
})

describe('AI session retry metadata', () => {
  async function makeCrepe() {
    const crepe = new Crepe({
      defaultValue: 'hello world',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'replacement'
          },
        },
      },
    })
    await crepe.create()
    return crepe
  }

  test('runAICmd persists instruction, label, and selection range', async () => {
    const crepe = await makeCrepe()
    try {
      crepe.editor.action(
        callCommand(runAICmd.key, {
          instruction: 'Improve writing',
          label: 'Improving writing',
        })
      )
      await flushStream()

      const session = crepe.editor.action((ctx) => ctx.get(aiSessionCtx.key))
      expect(session.lastInstruction).toBe('Improve writing')
      expect(session.lastLabel).toBe('Improving writing')
      expect(session.lastFrom).toBeGreaterThanOrEqual(0)
      expect(session.lastTo).toBeGreaterThanOrEqual(session.lastFrom)
    } finally {
      await crepe.destroy()
    }
  })

  test('rejects a second runAICmd while a session is in flight', async () => {
    const crepe = new Crepe({
      defaultValue: 'hello',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            // The provider hangs, so the caller sees `runAICmd` return
            // false.
            await new Promise(() => {})
            yield ''
          },
        },
      },
    })
    await crepe.create()
    try {
      const first = crepe.editor.action(
        callCommand(runAICmd.key, { instruction: 'first' })
      )
      const second = crepe.editor.action(
        callCommand(runAICmd.key, { instruction: 'second' })
      )

      expect(first).toBe(true)
      expect(second).toBe(false)
    } finally {
      await crepe.destroy()
    }
  })

  test('lastInstruction survives session cleanup so Retry can replay it', async () => {
    const crepe = await makeCrepe()
    try {
      crepe.editor.action(
        callCommand(runAICmd.key, { instruction: 'Improve writing' })
      )
      await flushStream()

      // Whether or not diff review activates, the persistent retry fields
      // must outlive the live session state.
      crepe.editor.action((ctx) => {
        ctx.get(commandsCtx).call(clearDiffReviewCmd.key)
      })

      const session = crepe.editor.action((ctx) => ctx.get(aiSessionCtx.key))
      expect(session.abortController).toBeNull()
      expect(session.label).toBe('')
      expect(session.lastInstruction).toBe('Improve writing')
    } finally {
      await crepe.destroy()
    }
  })
})

describe('AI review mode', () => {
  /// An editor with a provider that waits after each chunk for `next`.
  async function setup(config: Partial<AIFeatureConfig> = {}) {
    let release: () => void = () => {}
    const provider: AIProvider = async function* () {
      for (const chunk of ['new', 'er']) {
        yield chunk
        await new Promise<void>((resolve) => {
          release = resolve
        })
      }
    }
    const root = document.createElement('div')
    document.body.appendChild(root)
    const crepe = new Crepe({
      root,
      defaultValue: 'one\n\ntwo old end',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider,
          streaming: { throttleMs: 0 },
          ...config,
        },
      },
    })
    await crepe.create()
    onTestFinished(async () => {
      await crepe.destroy()
      root.remove()
    })
    const view = crepe.editor.ctx.get(editorViewCtx)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 10, 13))
    )
    crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
    await flushStream()
    const button = (name: string) =>
      root.querySelector<HTMLButtonElement>(
        `.milkdown-ai-diff-actions-btn-${name}`
      )!
    return {
      crepe,
      view,
      button,
      panel: root.querySelector<HTMLElement>('.milkdown-ai-diff-actions')!,
      session: () => crepe.editor.ctx.get(aiSessionCtx.key),
      target: () => diffPluginKey.getState(view.state)?.newDoc.textContent,
      next: async () => {
        release()
        await flushStream()
      },
    }
  }

  const buttons = ['accept', 'reject', 'retry']

  test('shows a review that takes no action before the stream ends', async () => {
    const { crepe, view, button, panel, target, next } = await setup()
    const { doc } = view.state
    expect(target()).toBe('onetwo new end')
    expect(view.state.selection.empty).toBe(true)
    expect(panel.dataset.show).toBe('true')
    expect(panel.dataset.owner).toBe('ai')
    expect(buttons.map((name) => button(name).disabled)).toEqual([
      true,
      true,
      true,
    ])
    const streamingClass = 'milkdown-ai-streaming-review'
    expect(view.dom.classList.contains(streamingClass)).toBe(true)
    expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(true)
    expect(view.state.doc).toBe(doc)

    await next()
    expect(target()).toBe('onetwo newer end')
    await next()
    expect(streamingPluginKey.getState(view.state)).toBeNull()
    expect(panel.dataset.owner).toBe('ai')
    expect(buttons.map((name) => button(name).disabled)).toEqual([
      false,
      false,
      false,
    ])
    expect(view.dom.classList.contains(streamingClass)).toBe(false)
    expect(view.state.doc).toBe(doc)
    button('accept').click()
    expect(crepe.getMarkdown()).toBe('one\n\ntwo newer end\n')
  })

  test('shows the indicator after the output', async () => {
    const provider: AIProvider = async function* () {
      yield 'new\n\n# Title'
      await new Promise(() => {})
    }
    const { view } = await setup({ provider })
    const indicator = view.dom.querySelector('.milkdown-ai-streaming-indicator')
    const added = Array.from(
      view.dom.querySelectorAll('.milkdown-diff-added-block')
    )
    expect(added.length).toBeGreaterThan(0)
    for (const widget of added)
      expect(
        widget.compareDocumentPosition(indicator!) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy()
  })

  test('keeps an AI-owned review of the partial output on Escape', async () => {
    const { view, button, panel, target } = await setup()
    const { doc } = view.state
    expect(dispatchKeyDown(view, 'Escape')).toBe(true)
    expect(streamingPluginKey.getState(view.state)).toBeNull()
    expect(target()).toBe('onetwo new end')
    expect(panel.dataset.owner).toBe('ai')
    expect(button('accept').disabled).toBe(false)
    expect(view.state.doc).toBe(doc)
  })

  test('keeps an AI-owned review when host code ends the stream', async () => {
    const { crepe, button, panel, target } = await setup()
    crepe.editor.action(callCommand(endStreamingCmd.key))
    expect(target()).toBe('onetwo new end')
    expect(panel.dataset.owner).toBe('ai')
    expect(button('accept').disabled).toBe(false)
  })

  test('leaves no review and no owner on an abort', async () => {
    const { crepe, panel, session, target } = await setup()
    crepe.editor.action(callCommand(abortAICmd.key))
    expect(target()).toBeUndefined()
    expect(panel.dataset.show).toBe('false')
    expect(session().diffOwnedByAI).toBe(false)
  })

  test('Retry selects the text again after a remote change moved it', async () => {
    const { view, button, session, next } = await setup()
    view.dispatch(
      view.state.tr
        .insertText('XYZ', 1)
        .setMeta(transactionOriginMeta, remoteOrigin)
    )
    await next()
    await next()
    expect([session().lastFrom, session().lastTo]).toEqual([13, 16])
    expect(view.state.doc.textBetween(13, 16)).toBe('old')
    expect(button('retry').disabled).toBe(false)
    button('retry').click()
    const stream = streamingPluginKey.getState(view.state)!
    expect([stream.insertPos, stream.insertEndPos]).toEqual([13, 16])
  })

  test('shows the indicator for a review stream over the full document', async () => {
    const { crepe, view } = await setup()
    crepe.editor.action(callCommand(abortAICmd.key))
    const run = (key: any, payload?: unknown) =>
      crepe.editor.action(callCommand(key, payload))
    const indicator = () =>
      view.dom.querySelector('.milkdown-ai-streaming-indicator')
    run(startStreamingCmd.key, { mode: 'review' })
    run(pushChunkCmd.key, 'one\n\nnew')
    expect(indicator()).not.toBeNull()
    run(endStreamingCmd.key)
    expect(indicator()).toBeNull()
  })

  /// Throw in the first view update for which `when` is true.
  function throwOnce(crepe: Crepe, when: (state: EditorState) => boolean) {
    const view = crepe.editor.ctx.get(editorViewCtx)
    let armed = true
    const plugin = new Plugin({
      view: () => ({
        update: ({ state }) => {
          if (!armed || !when(state)) return
          armed = false
          throw new Error('A plugin view failed')
        },
      }),
    })
    view.updateState(
      view.state.reconfigure({ plugins: [...view.state.plugins, plugin] })
    )
  }

  test('leaves no review when the end of the stream throws after it applied', async () => {
    const onError = vi.fn()
    const { crepe, target, next, session } = await setup({ onError })
    throwOnce(crepe, (state) => !streamingPluginKey.getState(state)?.active)
    await next()
    await next()
    expect(onError).toHaveBeenCalledOnce()
    expect(target()).toBeUndefined()
    expect(session().diffOwnedByAI).toBe(false)
    expect(
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'again' }))
    ).toBe(true)
  })

  test('leaves no stream when the start throws after the stream started', async () => {
    const onError = vi.fn()
    const { crepe, view, session } = await setup({ onError })
    crepe.editor.action(callCommand(abortAICmd.key))
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 10, 13))
    )
    throwOnce(
      crepe,
      (state) =>
        !!streamingPluginKey.getState(state)?.active && state.selection.empty
    )
    expect(
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
    ).toBe(false)
    expect(onError).toHaveBeenCalledOnce()
    expect(streamingPluginKey.getState(view.state)).toBeNull()
    expect(session().abortController).toBeNull()
  })

  test('stops the provider when a remote change conflicts', async () => {
    const onAbort = vi.fn()
    const { view, panel, session } = await setup({ onAbort })
    view.dispatch(
      view.state.tr
        .insertText('!', 11)
        .setMeta(transactionOriginMeta, remoteOrigin)
    )
    await flushStream()
    expect(onAbort).toHaveBeenCalledExactlyOnceWith('stream')
    expect(session().abortController).toBeNull()
    expect(panel.dataset.show).toBe('false')
    expect(view.state.doc.textContent).toBe('onetwo o!ld end')
  })
})

describe('AI keybindings', () => {
  test('Mod-Enter accepts all changes for an AI-owned diff review', async () => {
    const crepe = new Crepe({
      defaultValue: 'hello',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'unused'
          },
        },
      },
    })
    await crepe.create()
    try {
      // Simulate the end of an AI session: the streaming side flips
      // `diffOwnedByAI` on right before handing off to diff review.
      crepe.editor.action((ctx) => {
        const session = ctx.get(aiSessionCtx.key)
        ctx.set(aiSessionCtx.key, { ...session, diffOwnedByAI: true })
        ctx.get(commandsCtx).call(startDiffReviewCmd.key, 'goodbye')
      })

      const view = crepe.editor.ctx.get(editorViewCtx)
      expect(diffPluginKey.getState(view.state)?.active).toBe(true)

      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(true)
      expect(diffPluginKey.getState(view.state)?.active).toBeFalsy()
      expect(view.state.doc.textContent).toContain('goodbye')
    } finally {
      await crepe.destroy()
    }
  })

  test('Mod-Enter does not hijack a manually-started diff review', async () => {
    const crepe = new Crepe({
      defaultValue: 'hello',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'unused'
          },
        },
      },
    })
    await crepe.create()
    try {
      // Nothing flips `diffOwnedByAI` here. This stands for host code
      // that calls `startDiffReviewCmd` without the AI feature.
      crepe.editor.action((ctx) => {
        ctx.get(commandsCtx).call(startDiffReviewCmd.key, 'goodbye')
      })

      const view = crepe.editor.ctx.get(editorViewCtx)
      expect(diffPluginKey.getState(view.state)?.active).toBe(true)

      // Handler must let the event fall through; the diff stays active.
      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(false)
      expect(diffPluginKey.getState(view.state)?.active).toBe(true)
    } finally {
      await crepe.destroy()
    }
  })

  test('Esc aborts an in-flight AI session', async () => {
    const crepe = new Crepe({
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            // Hang indefinitely so the session stays open until aborted.
            await new Promise(() => {})
            yield ''
          },
          mode: 'direct',
        },
      },
    })
    await crepe.create()
    try {
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'test' }))
      await waitForAsync()

      const view = crepe.editor.ctx.get(editorViewCtx)
      expect(streamingPluginKey.getState(view.state)?.active).toBe(true)

      expect(dispatchKeyDown(view, 'Escape')).toBe(true)
      await waitForAsync()

      const session = crepe.editor.action((ctx) => ctx.get(aiSessionCtx.key))
      expect(session.abortController).toBeNull()
      expect(streamingPluginKey.getState(view.state)?.active).toBeFalsy()
    } finally {
      await crepe.destroy()
    }
  })

  test('Esc aborts a manual streaming session when no AI session is active', async () => {
    const crepe = new Crepe({
      features: { [CrepeFeature.AI]: true },
    })
    await crepe.create()
    try {
      crepe.editor.action((ctx) => {
        ctx.get(commandsCtx).call(startStreamingCmd.key, { insertAt: 'cursor' })
      })

      const view = crepe.editor.ctx.get(editorViewCtx)
      expect(streamingPluginKey.getState(view.state)?.active).toBe(true)
      // Sanity: no AI session is in flight.
      expect(
        crepe.editor.action((ctx) => ctx.get(aiSessionCtx.key).abortController)
      ).toBeNull()

      expect(dispatchKeyDown(view, 'Escape')).toBe(true)
      expect(streamingPluginKey.getState(view.state)?.active).toBeFalsy()
    } finally {
      await crepe.destroy()
    }
  })
})

describe('AI diff review of a list', () => {
  test('keeps a rejected deletion after other accepts and accept all', async () => {
    const crepe = new Crepe({
      defaultValue:
        'Intro text\n\n- mike delta\n\n  papa lima\n\n- oscar kilo\n\n- bravo alpha\n',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'unused'
          },
        },
      },
    })
    await crepe.create()
    try {
      const view = crepe.editor.ctx.get(editorViewCtx)
      const commands = crepe.editor.ctx.get(commandsCtx)
      const pending = () => {
        const state = diffPluginKey.getState(view.state)
        return state ? getPendingChanges(state) : []
      }
      commands.call(
        startDiffReviewCmd.key,
        'Intro text changed\n\n- mike delta\n\n  papa lima\n'
      )
      // Reject the deletion of the last two items.
      const deletion = pending().findIndex((c) => c.fromB === c.toB)
      expect(deletion).toBeGreaterThanOrEqual(0)
      expect(commands.call(rejectDiffChunkCmd.key, deletion)).toBe(true)
      // Accept the other changes one by one, then accept all.
      for (let step = 0; step < 5; step++) {
        const index = pending().findIndex((c) => c.fromB < c.toB)
        if (index < 0) break
        commands.call(acceptDiffChunkCmd.key, index)
      }
      if (diffPluginKey.getState(view.state))
        commands.call(acceptAllDiffsCmd.key)
      const markdown = crepe.getMarkdown()
      expect(markdown).toContain('Intro text changed')
      expect(markdown).toContain('oscar kilo')
      expect(markdown).toContain('bravo alpha')
    } finally {
      await crepe.destroy()
    }
  })
})

describe('AI diff review of a list with a code block', () => {
  const names = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet'
  const items = names.split(' ').map((name) => `- item ${name}`)
  const original = `${items.join('\n')}\n`
  const target = `${items
    .map((item) =>
      /bravo|echo|india/.test(item)
        ? `${item} CHANGED`
        : item.endsWith('golf')
          ? '- ```\n  golf\n  ```'
          : item
    )
    .join('\n')}\n`

  // jsdom has no IntersectionObserver. A code block waits for one before it
  // mounts its editor, so a stub that never fires keeps the block unmounted.
  beforeAll(() => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    )
  })
  afterAll(() => {
    vi.unstubAllGlobals()
  })

  test('an accept of the code block keeps a rejected edit', async () => {
    const crepe = new Crepe({
      defaultValue: original,
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'unused'
          },
        },
      },
    })
    await crepe.create()
    try {
      const view = crepe.editor.ctx.get(editorViewCtx)
      crepe.editor.ctx.get(commandsCtx).call(startDiffReviewCmd.key, target)
      // The buttons of the chunks, in the order of the doc.
      const buttons = (name: 'accept' | 'reject') =>
        Array.from(
          view.dom.querySelectorAll<HTMLButtonElement>(
            `.milkdown-diff-controls > .milkdown-diff-${name}`
          )
        )
      // bravo, echo, the golf text, the golf code block, india.
      expect(buttons('accept')).toHaveLength(5)
      buttons('reject')[0]!.click()
      expect(buttons('accept')).toHaveLength(4)
      buttons('accept')[2]!.click()
      view.state.doc.check()
      const markdown = crepe.getMarkdown()
      expect(markdown).toContain('- item bravo\n')
      expect(markdown).toContain('- item echo\n')
      expect(markdown).toContain('```\n  golf\n  ```')
      // The edits of echo and india, and the removal of the golf text, are
      // still pending.
      expect(buttons('accept')).toHaveLength(3)
    } finally {
      await crepe.destroy()
    }
  })
})

describe('AI diff actions accept all button', () => {
  test('is disabled when accept all can apply no change', async () => {
    const crepe = new Crepe({
      defaultValue: 'alpha\n\n- [ ] nuq\n\n- [ ] raq siq\n\n- [ ] zeq boq\n',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'unused'
          },
        },
      },
    })
    await crepe.create()
    try {
      const view = crepe.editor.ctx.get(editorViewCtx)
      const commands = crepe.editor.ctx.get(commandsCtx)
      crepe.editor.action((ctx) => {
        const session = ctx.get(aiSessionCtx.key)
        ctx.set(aiSessionCtx.key, { ...session, diffOwnedByAI: true })
        commands.call(
          startDiffReviewCmd.key,
          'alpha beta gamma delta epsilon zeta eta theta\n\n- [ ] nuq\n- [x] zeq boq\n'
        )
      })
      const host = view.dom.closest('.milkdown') ?? document.body
      const button = host.querySelector<HTMLButtonElement>(
        '.milkdown-ai-diff-actions-btn-accept'
      )!
      expect(button.disabled).toBe(false)
      // Keep `raq siq`, and accept the change of the list spread. The
      // rest of the list would undo the reject.
      commands.call(rejectDiffRangeCmd.key, {
        fromA: 15,
        toA: 27,
        fromB: 55,
        toB: 56,
      })
      commands.call(acceptDiffRangeCmd.key, {
        fromA: 7,
        toA: 8,
        fromB: 47,
        toB: 48,
      })
      expect(button.disabled).toBe(false)
      button.click()
      expect(diffPluginKey.getState(view.state)?.active).toBe(true)
      expect(crepe.getMarkdown()).toContain('raq siq')
      expect(button.disabled).toBe(true)
    } finally {
      await crepe.destroy()
    }
  })
})

describe('AI diff actions panel visibility', () => {
  /// Panels from earlier tests may linger in `document.body` until their
  /// editor view is fully torn down, so always look up the panel
  /// relative to the current crepe instance's `.milkdown` host.
  function findPanelFor(crepe: Crepe): HTMLElement | null {
    const view = crepe.editor.ctx.get(editorViewCtx)
    const host = view.dom.closest('.milkdown') ?? document.body
    return host.querySelector<HTMLElement>('.milkdown-ai-diff-actions')
  }

  test('panel stays hidden for a manually-started diff review', async () => {
    const crepe = new Crepe({
      defaultValue: 'hello',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'unused'
          },
        },
      },
    })
    await crepe.create()
    try {
      crepe.editor.action((ctx) => {
        ctx.get(commandsCtx).call(startDiffReviewCmd.key, 'goodbye')
      })

      expect(findPanelFor(crepe)?.dataset.show).toBe('false')
    } finally {
      await crepe.destroy()
    }
  })

  test('panel shows for an AI-owned diff review', async () => {
    const crepe = new Crepe({
      defaultValue: 'hello',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'unused'
          },
        },
      },
    })
    await crepe.create()
    try {
      crepe.editor.action((ctx) => {
        const session = ctx.get(aiSessionCtx.key)
        ctx.set(aiSessionCtx.key, { ...session, diffOwnedByAI: true })
        ctx.get(commandsCtx).call(startDiffReviewCmd.key, 'goodbye')
      })

      expect(findPanelFor(crepe)?.dataset.show).toBe('true')
    } finally {
      await crepe.destroy()
    }
  })

  test('Retry button clears the diff review and re-runs the stored prompt', async () => {
    // The provider hangs, so the re-issued AI session stays in streaming
    // and never returns to diff review during the assertions.
    const provider = vi.fn(async function* () {
      await new Promise(() => {})
      yield ''
    })
    const crepe = new Crepe({
      defaultValue: 'hello world',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: { [CrepeFeature.AI]: { provider } },
    })
    await crepe.create()
    try {
      // Stage the editor as if a previous AI run ended in diff review.
      // That state holds the retry metadata, the AI ownership flag and
      // an active diff. Skipping `runAICmd` keeps the assertions off a
      // full streaming round trip.
      crepe.editor.action((ctx) => {
        const session = ctx.get(aiSessionCtx.key)
        ctx.set(aiSessionCtx.key, {
          ...session,
          lastInstruction: 'Improve writing',
          lastLabel: 'Improving writing',
          lastFrom: 0,
          lastTo: 5,
          diffOwnedByAI: true,
        })
        ctx.get(commandsCtx).call(startDiffReviewCmd.key, 'goodbye')
      })

      const view = crepe.editor.ctx.get(editorViewCtx)
      expect(diffPluginKey.getState(view.state)?.active).toBe(true)

      const panel = findPanelFor(crepe)
      const retryBtn = panel?.querySelector<HTMLButtonElement>(
        '.milkdown-ai-diff-actions-btn-retry'
      )
      expect(retryBtn).not.toBeNull()
      expect(retryBtn?.disabled).toBe(false)

      retryBtn?.click()
      // The click handler runs synchronously; the provider call happens
      // on a microtask once streaming has been set up.
      await waitForAsync()

      // Diff review was cleared and a fresh streaming session is now in
      // flight (the hanging provider keeps it there for the rest of the
      // test).
      expect(diffPluginKey.getState(view.state)?.active).toBeFalsy()
      expect(streamingPluginKey.getState(view.state)?.active).toBe(true)
      // Provider received the persisted instruction.
      expect(provider).toHaveBeenCalled()
      const [promptContext] = provider.mock.calls[0] as unknown as [
        AIPromptContext,
      ]
      expect(promptContext.instruction).toBe('Improve writing')
    } finally {
      await crepe.destroy()
    }
  })
})

describe('AI instruction palette', () => {
  test('show() mounts a palette input under .milkdown-ai-instruction', async () => {
    const crepe = new Crepe({
      defaultValue: 'hello',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'unused'
          },
        },
      },
    })
    await crepe.create()
    try {
      useAIInstructionTooltipAPI(crepe.editor.ctx).show(0, 0)
      await nextTick()

      // Scope the lookup to this editor's `.milkdown` host so a stale
      // palette left in `document.body` by an earlier test can't make
      // the assertion accidentally pass.
      const view = crepe.editor.ctx.get(editorViewCtx)
      const host = view.dom.closest('.milkdown') ?? document.body
      const input = host.querySelector<HTMLInputElement>(
        '.milkdown-ai-instruction input'
      )
      expect(input).not.toBeNull()
    } finally {
      await crepe.destroy()
    }
  })
})

describe('public AI feature surface', () => {
  // A host that renders its own toolbar needs to reach the AI feature the
  // way Crepe's own button does: check whether a provider is configured,
  // then open the instruction palette over a range. These two helpers are
  // that public surface.
  //
  // They must resolve their slice by *name*, never by slice object. Each
  // package entry is bundled independently (see rollup.config.js), so a
  // host importing `Crepe` from `@milkdown/crepe` and these helpers from
  // `@milkdown/crepe/feature/ai` ends up with two distinct slice objects
  // and an object lookup would miss the registered one. Resolution is by
  // name in `Container.get`, which is why it survives the duplication.
  // `core/slice.ts` uses the same trick for `useCrepe`.
  // No `.use()` call registers these slices. They only need the slice
  // names of the real ones, and nothing reads their values.
  const duplicateProviderConfig = $ctx(
    {} as AIProviderConfigValue,
    'aiProviderConfig'
  )
  const duplicateTooltipAPI = $ctx(
    { show: () => {} },
    'aiInstructionTooltipAPI'
  )

  async function createAICrepe(provider: AIProvider) {
    const crepe = new Crepe({
      defaultValue: 'hello',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: { [CrepeFeature.AI]: { provider } },
    })
    await crepe.create()
    return crepe
  }

  test('the helpers resolve against a live editor', async () => {
    const provider: AIProvider = async function* () {
      yield 'unused'
    }
    const crepe = await createAICrepe(provider)
    try {
      const { ctx } = crepe.editor
      expect(useAIProviderConfig(ctx).provider).toBe(provider)
      expect(typeof useAIInstructionTooltipAPI(ctx).show).toBe('function')
    } finally {
      await crepe.destroy()
    }
  })

  test('name-based lookup lands on the instance the feature registers', async () => {
    const provider: AIProvider = async function* () {
      yield 'unused'
    }
    const crepe = await createAICrepe(provider)
    try {
      const { ctx } = crepe.editor
      // A renamed slice would leave the helpers resolving to nothing
      // while the object lookup kept working. This catches that skew.
      expect(useAIProviderConfig(ctx)).toBe(ctx.get(aiProviderConfig.key))
      expect(useAIInstructionTooltipAPI(ctx)).toBe(
        ctx.get(aiInstructionTooltipAPI.key)
      )
    } finally {
      await crepe.destroy()
    }
  })

  test('the helpers resolve by name, not by slice object identity', async () => {
    // Reproduce what the published package does to a host. It registers
    // slices that carry the real names as different objects, the copies
    // a separately bundled entry constructs, and leaves the
    // module-internal objects unregistered. The name lookup still lands.
    // A helper reverted to `ctx.get(<slice>.key)` makes this test throw,
    // which is the reason the helpers exist.
    const crepe = new Crepe({
      defaultValue: 'hello',
      features: { [CrepeFeature.AI]: false },
    })
    crepe.editor.use(duplicateProviderConfig).use(duplicateTooltipAPI)
    await crepe.create()
    try {
      const { ctx } = crepe.editor
      // The container holds none of the objects this module holds,
      // which is the real situation of a host.
      expect(() => ctx.get(aiProviderConfig.key)).toThrow(/aiProviderConfig/)
      expect(() => ctx.get(aiInstructionTooltipAPI.key)).toThrow(
        /aiInstructionTooltipAPI/
      )
      // The helpers find the registered copies regardless.
      expect(useAIProviderConfig(ctx)).toBe(
        ctx.get(duplicateProviderConfig.key)
      )
      expect(useAIInstructionTooltipAPI(ctx)).toBe(
        ctx.get(duplicateTooltipAPI.key)
      )
    } finally {
      await crepe.destroy()
    }
  })

  test('the helpers throw when the AI feature is disabled', async () => {
    const crepe = new Crepe({
      defaultValue: 'hello',
      features: { [CrepeFeature.AI]: false },
    })
    await crepe.create()
    try {
      const { ctx } = crepe.editor
      // The documented guard: ask the feature flags, not the slice.
      expect(useCrepeFeatures(ctx).get()).not.toContain(CrepeFeature.AI)
      expect(() => useAIProviderConfig(ctx)).toThrow()
      expect(() => useAIInstructionTooltipAPI(ctx)).toThrow()
    } finally {
      await crepe.destroy()
    }
  })
})

describe('AI diff of list markers', () => {
  // The marker of a list is how the list is written in markdown. A model
  // often answers with another one, and that is no change to review.
  async function changesOf(
    before: string,
    after: string,
    prepare?: (crepe: Crepe) => void
  ) {
    const crepe = new Crepe({
      defaultValue: before,
      features: { [CrepeFeature.AI]: true },
      featureConfigs: {
        [CrepeFeature.AI]: {
          provider: async function* () {
            yield 'unused'
          },
        },
      },
    })
    await crepe.create()
    try {
      prepare?.(crepe)
      crepe.editor.action((ctx) => {
        ctx.get(commandsCtx).call(startDiffReviewCmd.key, after)
      })
      const view = crepe.editor.ctx.get(editorViewCtx)
      return diffPluginKey.getState(view.state)?.changes ?? []
    } finally {
      await crepe.destroy()
    }
  }

  test.each([
    ['a bullet list', '* a\n* b', '- a\n- b'],
    ['an ordered list', '1. a\n2. b', '1) a\n2) b'],
    ['a nested list', '- a\n  - b', '* a\n  + b'],
  ])('sees no change in %s with another marker', async (_name, a, b) => {
    expect(await changesOf(a, b)).toHaveLength(0)
  })

  test('sees no change in a list with no marker that is read back with one', async () => {
    // A list that the editor made has no marker. It is written with `*`
    // and read back with it. The paragraph at the end keeps the editor
    // from adding one of its own.
    const markdown = '* text\n\nend'
    const changes = await changesOf(markdown, markdown, (crepe) => {
      crepe.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx)
        const list = view.state.doc.firstChild!
        view.dispatch(
          view.state.tr.setNodeMarkup(0, undefined, {
            ...list.attrs,
            marker: null,
          })
        )
        expect(view.state.doc.firstChild?.attrs.marker).toBeNull()
      })
    })
    expect(changes).toHaveLength(0)
  })

  test('still sees a change in the text of a list', async () => {
    expect(await changesOf('* a\n* b', '- a\n- c')).not.toHaveLength(0)
  })
})

describe('AI in a read-only editor', () => {
  // Read-only means that no party changes the document. The AI flow is a
  // user action, so it does nothing while `view.editable` is false, and
  // works again when the editor is editable again.
  function makeProvider() {
    return vi.fn(async function* () {
      yield 'replacement'
    })
  }

  async function makeCrepe(
    provider: AIProvider,
    extra: { mode?: 'direct' | 'review' } = {}
  ) {
    const crepe = new Crepe({
      defaultValue: 'hello world',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: { [CrepeFeature.AI]: { provider, ...extra } },
    })
    await crepe.create()
    return crepe
  }

  function hostOf(crepe: Crepe): Element {
    const view = crepe.editor.ctx.get(editorViewCtx)
    return view.dom.closest('.milkdown') ?? document.body
  }

  test('runAICmd and its dry run refuse, and work again when editable', async () => {
    const provider = makeProvider()
    const crepe = await makeCrepe(provider, { mode: 'direct' })
    try {
      const view = crepe.editor.ctx.get(editorViewCtx)
      const canRun = () =>
        crepe.editor.action((ctx) =>
          ctx.get(commandsCtx).get(runAICmd.key)({ instruction: 'go' })(
            view.state
          )
        )
      crepe.setReadonly(true)

      expect(canRun()).toBe(false)
      expect(
        crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      ).toBe(false)
      await flushStream()
      expect(provider).not.toHaveBeenCalled()
      expect(streamingPluginKey.getState(view.state)?.active).toBeFalsy()
      expect(crepe.getMarkdown()).toBe('hello world\n')
      const session = crepe.editor.action((ctx) => ctx.get(aiSessionCtx.key))
      expect(session.abortController).toBeNull()
      expect(session.lastInstruction).toBe('')

      crepe.setReadonly(false)
      expect(canRun()).toBe(true)
      expect(
        crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      ).toBe(true)
      await flushStream()
      expect(provider).toHaveBeenCalledTimes(1)
      expect(crepe.getMarkdown()).toContain('replacement')
    } finally {
      await crepe.destroy()
    }
  })

  test('the palette does not open, and a confirm in it does nothing', async () => {
    const provider = makeProvider()
    const crepe = await makeCrepe(provider)
    try {
      const palette = () =>
        hostOf(crepe).querySelector<HTMLElement>('.milkdown-ai-instruction')!

      crepe.setReadonly(true)
      useAIInstructionTooltipAPI(crepe.editor.ctx).show(1, 1)
      await nextTick()
      expect(palette().dataset.show).not.toBe('true')

      // The palette is open when the editor becomes read-only. It closes,
      // and an Enter that still reaches its input runs nothing.
      crepe.setReadonly(false)
      useAIInstructionTooltipAPI(crepe.editor.ctx).show(1, 1)
      await nextTick()
      expect(palette().dataset.show).toBe('true')
      crepe.setReadonly(true)
      expect(palette().dataset.show).toBe('false')

      const input = palette().querySelector<HTMLInputElement>('input')!
      input.value = 'Make it longer'
      input.dispatchEvent(new Event('input'))
      await nextTick()
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
      )
      await flushStream()
      expect(provider).not.toHaveBeenCalled()
      expect(crepe.getMarkdown()).toBe('hello world\n')

      crepe.setReadonly(false)
      useAIInstructionTooltipAPI(crepe.editor.ctx).show(1, 1)
      await nextTick()
      expect(palette().dataset.show).toBe('true')
    } finally {
      await crepe.destroy()
    }
  })

  // This test guards existing behavior: the toolbar already hides in a
  // read-only editor, and a press on a focused button already does
  // nothing. It passes without the read-only check of the AI feature.
  test('the toolbar AI button is not offered (existing behavior)', async () => {
    const provider = makeProvider()
    const crepe = await makeCrepe(provider)
    try {
      const view = crepe.editor.ctx.get(editorViewCtx)
      vi.spyOn(view, 'hasFocus').mockReturnValue(true)
      const toolbar = () =>
        hostOf(crepe).querySelector<HTMLElement>('.milkdown-toolbar')!
      const palette = () =>
        hostOf(crepe).querySelector<HTMLElement>('.milkdown-ai-instruction')!

      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 6))
      )
      await new Promise((resolve) => setTimeout(resolve, 50))
      const button = toolbar().querySelector<HTMLElement>(
        '[data-toolbar-item="ai"]'
      )!
      expect(button).not.toBeNull()

      crepe.setReadonly(true)
      // A press on a button that is still focused does nothing.
      button.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
      )
      await nextTick()
      expect(palette().dataset.show).not.toBe('true')
      // The toolbar does not show again for a new selection.
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 5))
      )
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(toolbar().dataset.show).toBe('false')
      expect(provider).not.toHaveBeenCalled()
    } finally {
      await crepe.destroy()
    }
  })

  test('a stream that runs when the editor becomes read-only is aborted and restored', async () => {
    let signal: AbortSignal | undefined
    let release = () => {}
    const provider: AIProvider = async function* (_context, abortSignal) {
      signal = abortSignal
      yield 'partial'
      await new Promise<void>((resolve) => {
        release = resolve
      })
      yield ' rest'
    }
    const crepe = await makeCrepe(provider)
    try {
      const view = crepe.editor.ctx.get(editorViewCtx)
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await flushStream()
      expect(streamingPluginKey.getState(view.state)?.active).toBe(true)

      crepe.setReadonly(true)
      expect(signal?.aborted).toBe(true)
      expect(streamingPluginKey.getState(view.state)?.active).toBeFalsy()
      expect(diffPluginKey.getState(view.state)?.active).toBeFalsy()
      expect(crepe.getMarkdown()).toBe('hello world\n')
      expect(
        crepe.editor.action((ctx) => ctx.get(aiSessionCtx.key).abortController)
      ).toBeNull()

      // A chunk that the provider yields after the abort changes nothing.
      release()
      await flushStream()
      expect(crepe.getMarkdown()).toBe('hello world\n')

      // A dry run starts no provider, so no session runs at the destroy.
      crepe.setReadonly(false)
      expect(
        crepe.editor.action((ctx) =>
          ctx.get(commandsCtx).get(runAICmd.key)({ instruction: 'go' })(
            view.state
          )
        )
      ).toBe(true)
    } finally {
      await crepe.destroy()
    }
  })

  test('a stream that host code starts is not aborted, and finishes', async () => {
    // The abort is for an AI session only. A host can stream into a
    // read-only editor on purpose with the commands of the streaming
    // plugin.
    const crepe = await makeCrepe(makeProvider())
    try {
      const view = crepe.editor.ctx.get(editorViewCtx)
      crepe.editor.action(
        callCommand(startStreamingCmd.key, { insertAt: 'cursor' })
      )
      expect(streamingPluginKey.getState(view.state)?.active).toBe(true)

      crepe.setReadonly(true)
      expect(streamingPluginKey.getState(view.state)?.active).toBe(true)

      crepe.editor.action(callCommand(pushChunkCmd.key, 'streamed'))
      await flushStream()
      expect(crepe.editor.action(callCommand(endStreamingCmd.key))).toBe(true)
      expect(streamingPluginKey.getState(view.state)?.active).toBeFalsy()
      expect(crepe.getMarkdown()).toContain('streamed')
    } finally {
      await crepe.destroy()
    }
  })

  test('Retry of an open review is disabled and does nothing', async () => {
    const provider = vi.fn(async function* () {
      await new Promise(() => {})
      yield ''
    })
    const crepe = await makeCrepe(provider)
    try {
      crepe.editor.action((ctx) => {
        const session = ctx.get(aiSessionCtx.key)
        ctx.set(aiSessionCtx.key, {
          ...session,
          lastInstruction: 'Improve writing',
          lastFrom: 0,
          lastTo: 5,
          diffOwnedByAI: true,
        })
        ctx.get(commandsCtx).call(startDiffReviewCmd.key, 'goodbye')
      })
      const view = crepe.editor.ctx.get(editorViewCtx)
      const retryBtn = hostOf(crepe).querySelector<HTMLButtonElement>(
        '.milkdown-ai-diff-actions-btn-retry'
      )!
      expect(retryBtn.disabled).toBe(false)

      crepe.setReadonly(true)
      expect(retryBtn.disabled).toBe(true)
      retryBtn.click()
      await waitForAsync()
      // The review stays open, and no new stream starts.
      expect(diffPluginKey.getState(view.state)?.active).toBe(true)
      expect(streamingPluginKey.getState(view.state)?.active).toBeFalsy()
      expect(provider).not.toHaveBeenCalled()

      crepe.setReadonly(false)
      expect(retryBtn.disabled).toBe(false)
      retryBtn.click()
      await waitForAsync()
      expect(streamingPluginKey.getState(view.state)?.active).toBe(true)
      expect(provider).toHaveBeenCalledTimes(1)
    } finally {
      await crepe.destroy()
    }
  })
})

describe('AI onAbort', () => {
  // A provider that yields one chunk and then waits for ever, so that
  // the session stays active until it is aborted.
  const hangingProvider: AIProvider = async function* () {
    yield 'partial'
    await new Promise(() => {})
    yield ''
  }

  async function makeCrepe(
    config: Partial<AIFeatureConfig> = {},
    provider: AIProvider = hangingProvider
  ) {
    const crepe = new Crepe({
      defaultValue: 'hello world',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: { [CrepeFeature.AI]: { provider, ...config } },
    })
    await crepe.create()
    return crepe
  }

  async function startSession(crepe: Crepe) {
    expect(
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
    ).toBe(true)
    await flushStream()
  }

  function stateOf(crepe: Crepe) {
    const view = crepe.editor.ctx.get(editorViewCtx)
    return {
      session: crepe.editor.ctx.get(aiSessionCtx.key).abortController,
      streaming: !!streamingPluginKey.getState(view.state)?.active,
      markdown: crepe.getMarkdown(),
    }
  }

  test("calls 'readonly' once, after the document is restored", async () => {
    let crepe: Crepe | undefined
    const seen: unknown[] = []
    const onAbort = vi.fn((reason: AIAbortReason) => {
      seen.push({ reason, ...stateOf(crepe!) })
    })
    const onError = vi.fn()
    crepe = await makeCrepe({ onAbort, onError })
    try {
      await startSession(crepe)
      crepe.setReadonly(true)
      expect(seen).toEqual([
        {
          reason: 'readonly',
          session: null,
          streaming: false,
          markdown: 'hello world\n',
        },
      ])
      // Later updates of the read-only editor do not call it again.
      crepe.setReadonly(true)
      const view = crepe.editor.ctx.get(editorViewCtx)
      view.dispatch(view.state.tr)
      expect(onAbort).toHaveBeenCalledTimes(1)
      expect(onError).not.toHaveBeenCalled()
    } finally {
      await crepe.destroy()
    }
  })

  test("calls 'user' once for abortAICmd, after the abort is complete", async () => {
    let crepe: Crepe | undefined
    const seen: unknown[] = []
    const onAbort = vi.fn((reason: AIAbortReason) => {
      const { session, streaming } = stateOf(crepe!)
      seen.push({ reason, session, streaming })
    })
    crepe = await makeCrepe({ onAbort, mode: 'direct' })
    try {
      await startSession(crepe)
      expect(
        crepe.editor.action(callCommand(abortAICmd.key, { keep: true }))
      ).toBe(true)
      expect(seen).toEqual([
        { reason: 'user', session: null, streaming: false },
      ])

      // A call that aborts nothing calls nothing.
      expect(crepe.editor.action(callCommand(abortAICmd.key))).toBe(false)
      expect(onAbort).toHaveBeenCalledTimes(1)

      // `keep` kept the partial output. With no `keep`, the document
      // goes back to its state before the next session.
      const kept = crepe.getMarkdown()
      expect(kept).toContain('partial')
      await startSession(crepe)
      crepe.editor.action(callCommand(abortAICmd.key))
      expect(onAbort).toHaveBeenCalledTimes(2)
      expect(onAbort).toHaveBeenLastCalledWith('user')
      expect(crepe.getMarkdown()).toBe(kept)
    } finally {
      await crepe.destroy()
    }
  })

  test('calls it once when an abort listener of the provider aborts again', async () => {
    const onAbort = vi.fn()
    const nested: boolean[] = []
    let crepe: Crepe | undefined
    const provider: AIProvider = async function* (_context, signal) {
      signal.addEventListener('abort', () => {
        nested.push(crepe!.editor.action(callCommand(abortAICmd.key)))
      })
      yield 'partial'
      await new Promise(() => {})
      yield ''
    }
    crepe = await makeCrepe({ onAbort }, provider)
    try {
      await startSession(crepe)
      expect(crepe.editor.action(callCommand(abortAICmd.key))).toBe(true)
      expect(nested).toEqual([false])
      expect(onAbort).toHaveBeenCalledTimes(1)
      expect(onAbort).toHaveBeenCalledWith('user')
      expect(stateOf(crepe)).toEqual({
        session: null,
        streaming: false,
        markdown: 'hello world\n',
      })
    } finally {
      await crepe.destroy()
    }
  })

  test('the session ends when host code ends its stream, and a later host stream stays', async () => {
    let signal: AbortSignal | undefined
    const provider: AIProvider = async function* (_context, s) {
      signal = s
      yield 'partial'
      await new Promise(() => {})
      yield ''
    }
    const onAbort = vi.fn()
    const crepe = await makeCrepe({ onAbort, mode: 'direct' }, provider)
    try {
      await startSession(crepe)
      // Host code ends the AI stream while the provider still runs, and
      // starts its own stream.
      crepe.editor.action((ctx) => {
        const commands = ctx.get(commandsCtx)
        expect(commands.call(endStreamingCmd.key)).toBe(true)
        expect(
          commands.call(startStreamingCmd.key, { insertAt: 'cursor' })
        ).toBe(true)
        commands.call(pushChunkCmd.key, 'host')
      })
      await flushStream()
      // The provider gets the signal at once, while it waits.
      expect(signal?.aborted).toBe(true)
      expect(stateOf(crepe).session).toBeNull()

      crepe.setReadonly(true)
      expect(onAbort).toHaveBeenCalledTimes(1)
      expect(onAbort).toHaveBeenCalledWith('stream')
      expect(stateOf(crepe).streaming).toBe(true)

      // The host stream goes on, and its output stays.
      expect(crepe.editor.action(callCommand(endStreamingCmd.key))).toBe(true)
      expect(crepe.getMarkdown()).toContain('partial')
      expect(crepe.getMarkdown()).toContain('host')
    } finally {
      await crepe.destroy()
    }
  })

  test('the AI session does not push into or end a stream that host code starts', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const provider: AIProvider = async function* () {
      yield 'partial'
      await gate
      yield 'late'
    }
    const onAbort = vi.fn()
    const crepe = await makeCrepe({ onAbort, mode: 'direct' }, provider)
    try {
      await startSession(crepe)
      crepe.editor.action((ctx) => {
        const commands = ctx.get(commandsCtx)
        commands.call(endStreamingCmd.key)
        commands.call(startStreamingCmd.key, { insertAt: 'cursor' })
      })
      release()
      await flushStream()
      // The provider is done, and the host stream goes on.
      expect(stateOf(crepe).session).toBeNull()
      expect(stateOf(crepe).streaming).toBe(true)
      crepe.editor.action(callCommand(endStreamingCmd.key))
      expect(crepe.getMarkdown()).toContain('partial')
      expect(crepe.getMarkdown()).not.toContain('late')
      expect(onAbort).toHaveBeenCalledTimes(1)
      expect(onAbort).toHaveBeenCalledWith('stream')
    } finally {
      await crepe.destroy()
    }
  })

  test('an abort leaves a stream that an abort listener of the provider starts', async () => {
    let crepe: Crepe | undefined
    const provider: AIProvider = async function* (_context, signal) {
      signal.addEventListener('abort', () => {
        crepe!.editor.action(
          callCommand(startStreamingCmd.key, { insertAt: 'cursor' })
        )
      })
      yield 'partial'
      await new Promise(() => {})
      yield ''
    }
    const onAbort = vi.fn()
    crepe = await makeCrepe({ onAbort }, provider)
    try {
      await startSession(crepe)
      crepe.setReadonly(true)
      expect(onAbort).toHaveBeenCalledTimes(1)
      expect(stateOf(crepe)).toEqual({
        session: null,
        streaming: true,
        markdown: 'hello world\n',
      })
    } finally {
      await crepe.destroy()
    }
  })

  test('does not call the provider when buildContext makes the editor read-only', async () => {
    let crepe: Crepe | undefined
    const provider = vi.fn(hangingProvider)
    const onAbort = vi.fn()
    const onError = vi.fn()
    crepe = await makeCrepe(
      {
        onAbort,
        onError,
        buildContext: (_ctx, instruction) => {
          crepe!.setReadonly(true)
          return { instruction, document: '', selection: '' }
        },
      },
      provider
    )
    try {
      expect(
        crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      ).toBe(false)
      await flushStream()
      expect(provider).not.toHaveBeenCalled()
      expect(onAbort).toHaveBeenCalledTimes(1)
      expect(onAbort).toHaveBeenCalledWith('readonly')
      expect(onError).not.toHaveBeenCalled()
      expect(stateOf(crepe)).toEqual({
        session: null,
        streaming: false,
        markdown: 'hello world\n',
      })
    } finally {
      await crepe.destroy()
    }
  })

  test('a throw from buildContext leaves the run that onAbort starts', async () => {
    let crepe: Crepe | undefined
    let calls = 0
    const onError = vi.fn()
    const onAbort = vi.fn(() => {
      crepe!.setReadonly(false)
      expect(
        crepe!.editor.action(
          callCommand(runAICmd.key, { instruction: 'again' })
        )
      ).toBe(true)
    })
    crepe = await makeCrepe({
      onAbort,
      onError,
      buildContext: (_ctx, instruction) => {
        calls += 1
        if (calls === 1) {
          crepe!.setReadonly(true)
          throw new Error('boom')
        }
        return { instruction, document: '', selection: '' }
      },
    })
    try {
      expect(
        crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      ).toBe(false)
      await flushStream()
      expect(onAbort).toHaveBeenCalledTimes(1)
      expect(onError).not.toHaveBeenCalled()
      const session = crepe.editor.ctx.get(aiSessionCtx.key)
      expect(session.abortController).not.toBeNull()
      expect(session.lastInstruction).toBe('again')
      expect(stateOf(crepe).streaming).toBe(true)
    } finally {
      await crepe.destroy()
    }
  })

  test('aborts the stream when the start dispatch makes the editor read-only', async () => {
    let crepe: Crepe | undefined
    const seen: unknown[] = []
    const provider = vi.fn(hangingProvider)
    const onAbort = vi.fn(() => {
      seen.push(stateOf(crepe!))
    })
    crepe = await makeCrepe({ onAbort }, provider)
    try {
      const view = crepe.editor.ctx.get(editorViewCtx)
      view.setProps({
        editable: (state) => !streamingPluginKey.getState(state)?.active,
      })
      expect(
        crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      ).toBe(false)
      await flushStream()
      expect(provider).not.toHaveBeenCalled()
      expect(onAbort).toHaveBeenCalledTimes(1)
      expect(onAbort).toHaveBeenCalledWith('readonly')
      // The stream cleanup is complete when `onAbort` is called.
      expect(seen).toEqual([
        { session: null, streaming: false, markdown: 'hello world\n' },
      ])
      expect(stateOf(crepe)).toEqual(seen[0])
      expect(view.editable).toBe(true)
    } finally {
      await crepe.destroy()
    }
  })

  test('a run that onError starts after a buildContext error stays', async () => {
    let crepe: Crepe | undefined
    let calls = 0
    const runs: boolean[] = []
    const seen: unknown[] = []
    const onAbort = vi.fn()
    const onError = vi.fn(() => {
      seen.push(stateOf(crepe!))
      crepe!.setReadonly(true)
      crepe!.setReadonly(false)
      runs.push(
        crepe!.editor.action(
          callCommand(runAICmd.key, { instruction: 'again' })
        )
      )
    })
    crepe = await makeCrepe({
      onAbort,
      onError,
      buildContext: (_ctx, instruction) => {
        calls += 1
        if (calls === 1) throw new Error('boom')
        return { instruction, document: '', selection: '' }
      },
    })
    try {
      expect(
        crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      ).toBe(false)
      await flushStream()
      // The failed session is cleaned up before `onError` is called, so
      // the read-only editor aborts nothing.
      expect(seen).toEqual([
        { session: null, streaming: false, markdown: 'hello world\n' },
      ])
      expect(onAbort).not.toHaveBeenCalled()
      expect(runs).toEqual([true])
      const session = crepe.editor.ctx.get(aiSessionCtx.key)
      expect(session.abortController).not.toBeNull()
      expect(session.lastInstruction).toBe('again')
      expect(stateOf(crepe).streaming).toBe(true)
    } finally {
      await crepe.destroy()
    }
  })

  test('is not called when the end of a run makes the editor read-only', async () => {
    const onAbort = vi.fn()
    const provider: AIProvider = async function* () {
      yield 'replacement'
    }
    const crepe = await makeCrepe({ onAbort }, provider)
    try {
      const view = crepe.editor.ctx.get(editorViewCtx)
      view.setProps({
        editable: (state) => !diffPluginKey.getState(state)?.active,
      })
      await startSession(crepe)
      expect(diffPluginKey.getState(view.state)?.active).toBe(true)
      expect(view.editable).toBe(false)
      expect(onAbort).not.toHaveBeenCalled()
      expect(stateOf(crepe).session).toBeNull()
    } finally {
      await crepe.destroy()
    }
  })

  test('reports an error from the final flush and aborts the stream', async () => {
    let failFlush = false
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const provider: AIProvider = async function* () {
      yield 'partial'
      await gate
      failFlush = true
    }
    const onAbort = vi.fn()
    const onError = vi.fn()
    const crepe = await makeCrepe(
      {
        onAbort,
        onError,
        streaming: {
          insertStrategy: () => {
            if (failFlush) throw new Error('boom')
            return { type: 'split-block' }
          },
        },
      },
      provider
    )
    try {
      await startSession(crepe)
      release()
      await flushStream()
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onError.mock.calls[0]?.[0].code).toBe('aiProviderError')
      expect(onAbort).not.toHaveBeenCalled()
      expect(stateOf(crepe)).toEqual({
        session: null,
        streaming: false,
        markdown: 'hello world\n',
      })
    } finally {
      await crepe.destroy()
    }
  })

  test('leaves a run that a host callback starts in the start dispatch', async () => {
    const provider = vi.fn(hangingProvider)
    const crepe = new Crepe({
      defaultValue: 'hello world',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: { [CrepeFeature.AI]: { provider } },
    })
    let nested: boolean | undefined
    crepe.editor.use(
      $prose(
        (ctx) =>
          new Plugin({
            view: () => ({
              update(view, prevState) {
                if (nested !== undefined) return
                const was = streamingPluginKey.getState(prevState)?.active
                if (was || !streamingPluginKey.getState(view.state)?.active)
                  return
                nested = false
                const commands = ctx.get(commandsCtx)
                commands.call(endStreamingCmd.key)
                nested = commands.call(runAICmd.key, { instruction: 'nested' })
              },
            }),
          })
      )
    )
    await crepe.create()
    try {
      expect(
        crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      ).toBe(false)
      expect(nested).toBe(true)
      await flushStream()
      const session = crepe.editor.ctx.get(aiSessionCtx.key)
      expect(session.abortController).not.toBeNull()
      expect(session.streamOwnedByAI).toBe(true)
      expect(session.lastInstruction).toBe('nested')
      expect(provider).toHaveBeenCalledTimes(1)
      expect(provider.mock.calls[0]?.[0].instruction).toBe('nested')
    } finally {
      await crepe.destroy()
    }
  })

  async function makeCrepeWithPlugin(
    config: Partial<AIFeatureConfig>,
    provider: AIProvider,
    makePlugin: (ctx: Ctx) => Plugin
  ) {
    const crepe = new Crepe({
      defaultValue: 'hello world',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: { [CrepeFeature.AI]: { provider, ...config } },
    })
    crepe.editor.use($prose(makePlugin))
    await crepe.create()
    return crepe
  }

  function makeCrepeWithView(
    config: Partial<AIFeatureConfig>,
    provider: AIProvider,
    onUpdate: (ctx: Ctx, view: EditorView, prevState: EditorState) => void
  ) {
    return makeCrepeWithPlugin(
      config,
      provider,
      (ctx) =>
        new Plugin({
          view: () => ({
            update: (view, prevState) => onUpdate(ctx, view, prevState),
          }),
        })
    )
  }

  test('aborts the stream and reports an error when a filter rejects the end', async () => {
    const provider: AIProvider = async function* () {
      yield 'partial'
    }
    const onError = vi.fn()
    const crepe = await makeCrepeWithPlugin(
      { onError, mode: 'direct' },
      provider,
      () =>
        new Plugin({
          filterTransaction: (tr) =>
            tr.getMeta(streamingPluginKey)?.type !== 'end',
        })
    )
    try {
      await startSession(crepe)
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onError.mock.calls[0]?.[0].code).toBe('aiProviderError')
      expect(stateOf(crepe)).toEqual({
        session: null,
        streaming: false,
        markdown: 'hello world\n',
      })
    } finally {
      await crepe.destroy()
    }
  })

  test('a rejected end with diff review clears the review and aborts the stream', async () => {
    const provider: AIProvider = async function* () {
      yield 'partial'
    }
    const onError = vi.fn()
    const crepe = await makeCrepeWithPlugin(
      { onError },
      provider,
      () =>
        new Plugin({
          filterTransaction: (tr) =>
            tr.getMeta(streamingPluginKey)?.type !== 'end',
        })
    )
    try {
      await startSession(crepe)
      const view = crepe.editor.ctx.get(editorViewCtx)
      expect(onError).toHaveBeenCalledTimes(1)
      expect(diffPluginKey.getState(view.state)?.active).toBeFalsy()
      expect(crepe.editor.ctx.get(aiSessionCtx.key).diffOwnedByAI).toBe(false)
      expect(stateOf(crepe)).toEqual({
        session: null,
        streaming: false,
        markdown: 'hello world\n',
      })
    } finally {
      await crepe.destroy()
    }
  })

  test('a run that the abort of a takeover starts waits for the diff handoff', async () => {
    let crepe: Crepe | undefined
    const runs: boolean[] = []
    const runAgain = () =>
      runs.push(
        crepe!.editor.action(
          callCommand(runAICmd.key, { instruction: 'again' })
        )
      )
    const provider: AIProvider = async function* (_context, signal) {
      signal.addEventListener('abort', runAgain)
      yield 'partial'
      await new Promise(() => {})
      yield ''
    }
    const onAbort = vi.fn(runAgain)
    crepe = await makeCrepe({ onAbort }, provider)
    try {
      await startSession(crepe)
      crepe.editor.action(callCommand(endStreamingCmd.key))
      await flushStream()
      const view = crepe.editor.ctx.get(editorViewCtx)
      // The review of the host is open, so no new run starts.
      expect(diffPluginKey.getState(view.state)?.active).toBe(true)
      expect(runs).toEqual([false, false])
      expect(onAbort).toHaveBeenCalledTimes(1)
      expect(onAbort).toHaveBeenCalledWith('stream')
      expect(stateOf(crepe).session).toBeNull()
    } finally {
      await crepe.destroy()
    }
  })

  test('signals the provider when host code takes over the stream', async () => {
    let signal: AbortSignal | undefined
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const provider: AIProvider = async function* (_context, s) {
      signal = s
      yield 'partial'
      await gate
      yield 'late'
      await new Promise(() => {})
    }
    const onAbort = vi.fn()
    const crepe = await makeCrepe({ onAbort }, provider)
    try {
      await startSession(crepe)
      crepe.editor.action(callCommand(endStreamingCmd.key))
      release()
      await flushStream()
      expect(signal?.aborted).toBe(true)
      expect(onAbort).toHaveBeenCalledTimes(1)
      expect(onAbort).toHaveBeenCalledWith('stream')
      expect(stateOf(crepe).session).toBeNull()
    } finally {
      await crepe.destroy()
    }
  })

  test('returns false when a filter rejects the start transaction', async () => {
    const provider = vi.fn(hangingProvider)
    const crepe = await makeCrepeWithPlugin(
      {},
      provider,
      () =>
        new Plugin({
          filterTransaction: (tr) =>
            tr.getMeta(streamingPluginKey)?.type !== 'start',
        })
    )
    try {
      expect(
        crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      ).toBe(false)
      await flushStream()
      expect(provider).not.toHaveBeenCalled()
      const session = crepe.editor.ctx.get(aiSessionCtx.key)
      expect(session.abortController).toBeNull()
      expect(session.streamOwnedByAI).toBe(false)
    } finally {
      await crepe.destroy()
    }
  })

  test('reports a final flush error also when its stream abort throws', async () => {
    let failFlush = false
    let thrown = false
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const provider: AIProvider = async function* () {
      yield 'partial'
      await gate
      failFlush = true
    }
    const onError = vi.fn()
    const flushError = new Error('boom')
    const crepe = await makeCrepeWithView(
      {
        onError,
        streaming: {
          insertStrategy: () => {
            if (failFlush) throw flushError
            return { type: 'split-block' }
          },
        },
      },
      provider,
      (_ctx, view, prev) => {
        const was = streamingPluginKey.getState(prev)?.active
        if (thrown || !was || streamingPluginKey.getState(view.state)?.active)
          return
        thrown = true
        throw new Error('listener failed')
      }
    )
    try {
      await startSession(crepe)
      release()
      await flushStream()
      expect(thrown).toBe(true)
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onError.mock.calls[0]?.[0].code).toBe('aiProviderError')
      expect(onError.mock.calls[0]?.[0].cause).toBe(flushError)
      const session = crepe.editor.ctx.get(aiSessionCtx.key)
      expect(session.abortController).toBeNull()
      expect(session.diffOwnedByAI).toBe(false)
    } finally {
      await crepe.destroy()
    }
  })

  test('leaves a stream that a host callback starts in the start dispatch', async () => {
    const provider = vi.fn(hangingProvider)
    let replaced = false
    const crepe = await makeCrepeWithView({}, provider, (ctx, view, prev) => {
      if (replaced) return
      const was = streamingPluginKey.getState(prev)?.active
      if (was || !streamingPluginKey.getState(view.state)?.active) return
      replaced = true
      const commands = ctx.get(commandsCtx)
      commands.call(endStreamingCmd.key)
      commands.call(startStreamingCmd.key, { insertAt: 'cursor' })
    })
    try {
      expect(
        crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      ).toBe(false)
      await flushStream()
      expect(provider).not.toHaveBeenCalled()
      const session = crepe.editor.ctx.get(aiSessionCtx.key)
      expect(session.abortController).toBeNull()
      expect(session.streamOwnedByAI).toBe(false)
      crepe.setReadonly(true)
      expect(stateOf(crepe).streaming).toBe(true)
    } finally {
      await crepe.destroy()
    }
  })

  test('signals the provider also when the stream abort throws', async () => {
    let failFlush = false
    let signal: AbortSignal | undefined
    const provider: AIProvider = async function* (_context, s) {
      signal = s
      yield 'partial'
      await new Promise(() => {})
      yield ''
    }
    const crepe = await makeCrepe(
      {
        streaming: {
          insertStrategy: () => {
            if (failFlush) throw new Error('boom')
            return { type: 'split-block' }
          },
        },
      },
      provider
    )
    try {
      await startSession(crepe)
      failFlush = true
      expect(() =>
        crepe.editor.action(callCommand(abortAICmd.key, { keep: true }))
      ).toThrow('boom')
      expect(signal?.aborted).toBe(true)
      expect(stateOf(crepe).session).toBeNull()
    } finally {
      failFlush = false
      await crepe.destroy()
    }
  })

  test('calls onError also when the stream abort of a failed run throws', async () => {
    const onError = vi.fn()
    let thrown = false
    const crepe = await makeCrepeWithView(
      {
        onError,
        buildContext: () => {
          throw new Error('context failed')
        },
      },
      hangingProvider,
      (_ctx, view, prev) => {
        const was = streamingPluginKey.getState(prev)?.active
        if (thrown || !was || streamingPluginKey.getState(view.state)?.active)
          return
        thrown = true
        throw new Error('listener failed')
      }
    )
    try {
      expect(() =>
        crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      ).toThrow('listener failed')
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onError.mock.calls[0]?.[0].code).toBe('aiBuildContextError')
      expect(stateOf(crepe).session).toBeNull()
    } finally {
      await crepe.destroy()
    }
  })

  test("calls 'user' once for Esc", async () => {
    const onAbort = vi.fn()
    const crepe = await makeCrepe({ onAbort })
    try {
      const view = crepe.editor.ctx.get(editorViewCtx)
      await startSession(crepe)
      expect(dispatchKeyDown(view, 'Escape')).toBe(true)
      expect(onAbort).toHaveBeenCalledTimes(1)
      expect(onAbort).toHaveBeenCalledWith('user')
      // Esc with no session does not abort an AI session.
      dispatchKeyDown(view, 'Escape')
      expect(onAbort).toHaveBeenCalledTimes(1)
    } finally {
      await crepe.destroy()
    }
  })

  test('is not called at the normal end of a run', async () => {
    const onAbort = vi.fn()
    const provider: AIProvider = async function* () {
      yield 'replacement'
    }
    const crepe = await makeCrepe({ onAbort }, provider)
    try {
      await startSession(crepe)
      const view = crepe.editor.ctx.get(editorViewCtx)
      expect(diffPluginKey.getState(view.state)?.active).toBe(true)
      // Retry of the review starts a new run and aborts nothing.
      const retryBtn = (
        view.dom.closest('.milkdown') ?? document.body
      ).querySelector<HTMLButtonElement>('.milkdown-ai-diff-actions-btn-retry')!
      retryBtn.click()
      await flushStream()
      expect(onAbort).not.toHaveBeenCalled()
    } finally {
      await crepe.destroy()
    }
  })

  test('is not called for a provider error', async () => {
    const onAbort = vi.fn()
    const onError = vi.fn()
    const provider: AIProvider = async function* () {
      yield 'partial'
      throw new Error('boom')
    }
    const crepe = await makeCrepe({ onAbort, onError }, provider)
    try {
      await startSession(crepe)
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onAbort).not.toHaveBeenCalled()
    } finally {
      await crepe.destroy()
    }
  })

  test('is not called when the editor is destroyed', async () => {
    const onAbort = vi.fn()
    const crepe = await makeCrepe({ onAbort })
    await startSession(crepe)
    await crepe.destroy()
    await flushStream()
    expect(onAbort).not.toHaveBeenCalled()
  })

  test('is not called for a stream that host code starts', async () => {
    const onAbort = vi.fn()
    const crepe = await makeCrepe({ onAbort })
    try {
      crepe.editor.action(
        callCommand(startStreamingCmd.key, { insertAt: 'cursor' })
      )
      crepe.setReadonly(true)
      const view = crepe.editor.ctx.get(editorViewCtx)
      expect(dispatchKeyDown(view, 'Escape')).toBe(true)
      expect(onAbort).not.toHaveBeenCalled()
    } finally {
      await crepe.destroy()
    }
  })

  test('is not called when no session runs', async () => {
    const onAbort = vi.fn()
    const crepe = await makeCrepe({ onAbort })
    try {
      crepe.setReadonly(true)
      crepe.setReadonly(false)
      crepe.editor.action(callCommand(abortAICmd.key))
      expect(onAbort).not.toHaveBeenCalled()
    } finally {
      await crepe.destroy()
    }
  })

  test('a handler that throws does not break the editor', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onAbort = vi.fn(() => {
      throw new Error('handler failed')
    })
    const crepe = await makeCrepe({ onAbort })
    try {
      await startSession(crepe)
      expect(() => crepe.setReadonly(true)).not.toThrow()
      expect(onAbort).toHaveBeenCalledTimes(1)
      expect(consoleError).toHaveBeenCalledWith(
        '[milkdown/ai] onAbort handler failed:',
        expect.any(Error)
      )
      expect(stateOf(crepe)).toEqual({
        session: null,
        streaming: false,
        markdown: 'hello world\n',
      })
      crepe.setReadonly(false)
      await startSession(crepe)
    } finally {
      consoleError.mockRestore()
      await crepe.destroy()
    }
  })

  test('a handler can make the editor editable and run the request again', async () => {
    let crepe: Crepe | undefined
    const runs: boolean[] = []
    const onAbort = vi.fn(() => {
      crepe!.setReadonly(false)
      runs.push(
        crepe!.editor.action(
          callCommand(runAICmd.key, { instruction: 'again' })
        )
      )
    })
    crepe = await makeCrepe({ onAbort })
    try {
      await startSession(crepe)
      crepe.setReadonly(true)
      await flushStream()
      expect(onAbort).toHaveBeenCalledTimes(1)
      expect(runs).toEqual([true])
      expect(crepe.readonly).toBe(false)
      const session = crepe.editor.action((ctx) => ctx.get(aiSessionCtx.key))
      expect(session.abortController).not.toBeNull()
      expect(session.lastInstruction).toBe('again')
      expect(stateOf(crepe).streaming).toBe(true)
    } finally {
      await crepe.destroy()
    }
  })

  test('a handler can destroy the editor', async () => {
    let crepe: Crepe | undefined
    let destroyed: Promise<unknown> | undefined
    const onAbort = vi.fn(() => {
      destroyed = crepe!.destroy()
    })
    crepe = await makeCrepe({ onAbort })
    await startSession(crepe)
    expect(() => crepe.setReadonly(true)).not.toThrow()
    await destroyed
    await flushStream()
    expect(onAbort).toHaveBeenCalledTimes(1)
  })

  test('the default onError still logs each error with console.error', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const provider: AIProvider = async function* () {
      yield 'partial'
      throw new Error('boom')
    }
    const crepe = await makeCrepe({}, provider)
    try {
      await startSession(crepe)
      expect(consoleError).toHaveBeenCalledTimes(1)
      expect(consoleError.mock.calls[0]?.[0]).toBe(
        '[milkdown/ai] [aiProviderError]'
      )
      // A read-only abort logs nothing: it is no error, and `onAbort` has
      // no default.
      crepe.setReadonly(false)
      crepe.editor.ctx.update(aiProviderConfig.key, (prev) => ({
        ...prev,
        provider: hangingProvider,
      }))
      await startSession(crepe)
      crepe.setReadonly(true)
      expect(consoleError).toHaveBeenCalledTimes(1)
      expect(consoleWarn).not.toHaveBeenCalled()
    } finally {
      consoleError.mockRestore()
      consoleWarn.mockRestore()
      await crepe.destroy()
    }
  })
})

describe('AI session when the editor is destroyed', () => {
  // `runProvider` runs with no caller that awaits it, so a throw in it is
  // an unhandled rejection. Collect them for the time of each test.
  function watchRejections() {
    // The tsconfig of the package has no Node types.
    const { process } = globalThis as unknown as {
      process: {
        on: (event: string, listener: (reason: unknown) => void) => void
        off: (event: string, listener: (reason: unknown) => void) => void
      }
    }
    const reasons: unknown[] = []
    const onRejection = (reason: unknown) => {
      reasons.push(reason)
    }
    process.on('unhandledRejection', onRejection)
    // The listener goes when the test ends, also when the setup fails.
    onTestFinished(() => {
      process.off('unhandledRejection', onRejection)
    })
    return { reasons }
  }

  // A provider that yields one chunk, then waits until the test releases
  // it, then yields one more chunk.
  function makeProvider() {
    const state = {
      signal: undefined as AbortSignal | undefined,
      release: () => {},
    }
    const provider = vi.fn(async function* (
      _context: AIPromptContext,
      signal: AbortSignal
    ) {
      state.signal = signal
      yield 'partial'
      await new Promise<void>((resolve) => {
        state.release = resolve
      })
      yield ' rest'
    })
    return { provider, state }
  }

  async function makeCrepe(
    provider: AIProvider,
    extra: Partial<{
      onError: (error: unknown) => void
      buildContext: (ctx: unknown, instruction: string) => AIPromptContext
    }> = {}
  ) {
    const crepe = new Crepe({
      defaultValue: 'hello world',
      features: { [CrepeFeature.AI]: true },
      featureConfigs: { [CrepeFeature.AI]: { provider, ...extra } },
    })
    await crepe.create()
    return crepe
  }

  test('aborts the provider, and runs no code on the gone editor', async () => {
    const rejections = watchRejections()
    const { provider, state } = makeProvider()
    const onError = vi.fn()
    const crepe = await makeCrepe(provider, { onError })
    crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
    await flushStream()
    expect(state.signal?.aborted).toBe(false)

    await crepe.destroy()
    expect(state.signal?.aborted).toBe(true)

    // The provider goes on after the destroy, as a provider that does
    // not read its signal does.
    state.release()
    await flushStream()
    expect(rejections.reasons).toEqual([])
    expect(onError).not.toHaveBeenCalled()

    // A second destroy does nothing.
    await crepe.destroy()
    await flushStream()
    expect(rejections.reasons).toEqual([])
  })

  test('a provider that rejects on abort causes no rejection and no onError', async () => {
    const rejections = watchRejections()
    let signal: AbortSignal | undefined
    // The usual `fetch` case: the read rejects when the signal aborts.
    const provider = vi.fn(async function* (
      _context: AIPromptContext,
      abortSignal: AbortSignal
    ) {
      signal = abortSignal
      yield 'partial'
      await new Promise<void>((_resolve, reject) => {
        abortSignal.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError'))
        )
      })
      yield ' rest'
    })
    const onError = vi.fn()
    const crepe = await makeCrepe(provider, { onError })
    crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
    await flushStream()
    await crepe.destroy()
    await flushStream()
    expect(signal?.aborted).toBe(true)
    expect(rejections.reasons).toEqual([])
    expect(onError).not.toHaveBeenCalled()
  })

  test('a session whose controller is aborted directly is cleared', async () => {
    const rejections = watchRejections()
    const { provider, state } = makeProvider()
    const crepe = await makeCrepe(provider)
    try {
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await flushStream()
      const session = () =>
        crepe.editor.action((ctx) => ctx.get(aiSessionCtx.key))
      session().abortController?.abort()
      state.release()
      await flushStream()
      expect(session().abortController).toBeNull()
      expect(session().label).toBe('')
      expect(rejections.reasons).toEqual([])
    } finally {
      await crepe.destroy()
    }
  })

  test('a destroy that buildContext starts aborts the session', async () => {
    const rejections = watchRejections()
    const { provider, state } = makeProvider()
    const onError = vi.fn()
    let destroyed: Promise<unknown> | undefined
    let crepe: Crepe | undefined
    crepe = await makeCrepe(provider, {
      onError,
      buildContext: (_ctx, instruction) => {
        destroyed = crepe!.destroy()
        return { document: '', selection: '', instruction }
      },
    })
    expect(
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
    ).toBe(false)
    await destroyed
    await flushStream()
    // The destroy aborted the session, so the provider does not get the
    // prompt context.
    expect(provider).not.toHaveBeenCalled()
    state.release()
    await flushStream()
    expect(rejections.reasons).toEqual([])
    expect(onError).not.toHaveBeenCalled()
  })

  test('a destroy that buildContext starts, then a throw, ends the command', async () => {
    const rejections = watchRejections()
    const { provider } = makeProvider()
    const onError = vi.fn()
    let destroyed: Promise<unknown> | undefined
    let crepe: Crepe | undefined
    crepe = await makeCrepe(provider, {
      onError,
      buildContext: () => {
        destroyed = crepe!.destroy()
        throw new Error('fail after destroy')
      },
    })
    const result = crepe.editor.action(
      callCommand(runAICmd.key, { instruction: 'go' })
    )
    expect(result).toBe(false)
    await destroyed
    await flushStream()
    expect(provider).not.toHaveBeenCalled()
    expect(rejections.reasons).toEqual([])
    expect(onError).not.toHaveBeenCalled()
  })

  test('a destroy right after abortAICmd runs no code on the gone editor', async () => {
    const rejections = watchRejections()
    const { provider, state } = makeProvider()
    const onError = vi.fn()
    const crepe = await makeCrepe(provider, { onError })
    crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
    await flushStream()
    crepe.editor.action(callCommand(abortAICmd.key))
    await crepe.destroy()
    state.release()
    await flushStream()
    expect(state.signal?.aborted).toBe(true)
    expect(rejections.reasons).toEqual([])
    expect(onError).not.toHaveBeenCalled()
  })

  test('a destroy while the diff review is open runs no code on the gone editor', async () => {
    const rejections = watchRejections()
    const provider = vi.fn(async function* () {
      yield 'replacement'
    })
    const onError = vi.fn()
    const crepe = await makeCrepe(provider, { onError })
    crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
    await flushStream()
    const view = crepe.editor.ctx.get(editorViewCtx)
    expect(diffPluginKey.getState(view.state)?.active).toBe(true)
    await crepe.destroy()
    await crepe.destroy()
    await flushStream()
    expect(rejections.reasons).toEqual([])
    expect(onError).not.toHaveBeenCalled()
  })
})
