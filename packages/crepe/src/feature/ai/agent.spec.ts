import type { AgentReviewResult } from '@milkdown/kit/plugin/agent'
import type { EditorView } from '@milkdown/kit/prose/view'

import { commandsCtx, editorViewCtx } from '@milkdown/kit/core'
import { agentConfig, createAgentSession } from '@milkdown/kit/plugin/agent'
import {
  diffConfig,
  diffPluginKey,
  startDiffReviewCmd,
} from '@milkdown/kit/plugin/diff'
import {
  streamingConfig,
  streamingPluginKey,
} from '@milkdown/kit/plugin/streaming'
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state'
import { callCommand, replaceAll } from '@milkdown/kit/utils'
import { describe, expect, test, vi } from 'vitest'

import type { AIFeatureConfig } from './types'

import { Crepe } from '../../core'
import { CrepeFeature } from '../index'
import { runAICmd } from './commands'

/// Wait for the events of the session, which come in a microtask, and
/// for the provider of `runAICmd`.
async function settle() {
  for (let i = 0; i < 5; i++)
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

async function setup(value: string, config: AIFeatureConfig = {}) {
  const crepe = new Crepe({
    defaultValue: value,
    features: { [CrepeFeature.AI]: true },
    featureConfigs: { [CrepeFeature.AI]: config },
  })
  await crepe.create()
  const view = crepe.editor.ctx.get(editorViewCtx)
  const host = (view.dom.closest('.milkdown') as HTMLElement) ?? document.body
  // Look up the panels in the host of this editor, so that a panel of an
  // earlier test cannot make an assertion pass. New plugin views put the
  // editor in a new `.milkdown` container, so look it up each time.
  const liveHost = () =>
    (view.dom.closest('.milkdown') as HTMLElement | null) ?? document.body
  const indicator = () =>
    liveHost().querySelector<HTMLElement>('.milkdown-ai-agent-pending')
  const diffPanel = () =>
    liveHost().querySelector<HTMLElement>('.milkdown-ai-diff-actions')!
  const button = (panel: HTMLElement | null, name: string) =>
    panel?.querySelector<HTMLButtonElement>(`[class~="${name}"]`) ?? null
  const reviewing = () => !!diffPluginKey.getState(view.state)?.active
  return { crepe, view, host, indicator, diffPanel, button, reviewing }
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
  return (
    view.someProp('handleKeyDown', (handler) =>
      handler(view, event) ? true : undefined
    ) === true
  )
}

describe('the agent plugin in the AI feature', () => {
  test('loads with the ignore attrs of Crepe and passes the config', async () => {
    const { crepe } = await setup('A', { agent: { maxReadChars: 500 } })
    try {
      const config = crepe.editor.ctx.get(agentConfig.key)
      expect(config.ignoreAttrs).toEqual({
        bullet_list: ['marker'],
        ordered_list: ['delimiter'],
      })
      expect(config.maxReadChars).toBe(500)
    } finally {
      await crepe.destroy()
    }
  })

  test('takes the ignore attrs of the diff config, unless it has its own', async () => {
    const diff = { ignoreAttrs: { heading: ['level'] } }
    const first = await setup('A', { diff })
    const second = await setup('A', {
      diff,
      agent: { ignoreAttrs: { paragraph: ['x'] } },
    })
    try {
      expect(first.crepe.editor.ctx.get(agentConfig.key).ignoreAttrs).toEqual(
        diff.ignoreAttrs
      )
      expect(second.crepe.editor.ctx.get(agentConfig.key).ignoreAttrs).toEqual({
        paragraph: ['x'],
      })
    } finally {
      await first.crepe.destroy()
      await second.crepe.destroy()
    }
  })
})

describe('the agent pending indicator', () => {
  test('shows the number of pending changes and updates', async () => {
    const { crepe, indicator } = await setup('Alpha\n\nBeta\n\nGamma')
    try {
      expect(indicator()?.dataset.show).toBe('false')
      // The session starts after the editor.
      const session = crepe.editor.action(
        createAgentSession({ mode: 'review' })
      )
      await settle()
      expect(indicator()?.dataset.show).toBe('false')

      await session.call('edit_block', {
        block: 'b1',
        old_text: 'Alpha',
        new_text: 'One',
      })
      await settle()
      const panel = indicator()!
      expect(panel.dataset.show).toBe('true')
      expect(panel.dataset.count).toBe('1')
      expect(
        panel.querySelector('.milkdown-ai-agent-pending-text')?.textContent
      ).toBe('1 pending change')

      await session.call('edit_block', {
        block: 'b3',
        old_text: 'Gamma',
        new_text: 'Three',
      })
      await settle()
      expect(panel.dataset.count).toBe('2')
      expect(
        panel.querySelector('.milkdown-ai-agent-pending-text')?.textContent
      ).toBe('2 pending changes')
      const labels = [
        ...panel.querySelectorAll('.milkdown-ai-agent-pending-btn-label'),
      ].map((label) => label.textContent)
      expect(labels).toEqual(['Discard', 'Review'])
      session.dispose()
    } finally {
      await crepe.destroy()
    }
  })

  test('hides after Discard, and keeps the selection', async () => {
    const { crepe, view, indicator, button } = await setup('Alpha\n\nBeta')
    try {
      const session = crepe.editor.action(
        createAgentSession({ mode: 'review' })
      )
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 3))
      )
      await session.call('edit_block', {
        block: 'b2',
        old_text: 'Beta',
        new_text: 'Two',
      })
      await settle()
      const selection = view.state.selection
      expect(indicator()?.dataset.show).toBe('true')

      button(indicator(), 'milkdown-ai-agent-pending-btn-discard')!.click()
      expect(session.pending).toEqual([])
      expect(indicator()?.dataset.show).toBe('false')
      await settle()
      expect(indicator()?.dataset.show).toBe('false')
      expect(view.state.selection.eq(selection)).toBe(true)
      expect(crepe.getMarkdown()).toBe('Alpha\n\nBeta\n')
      session.dispose()
    } finally {
      await crepe.destroy()
    }
  })

  test('hides after dispose, and follows the next session', async () => {
    const { crepe, indicator } = await setup('Alpha')
    try {
      const first = crepe.editor.action(createAgentSession({ mode: 'review' }))
      await first.call('insert_blocks', { after: 'b1', markdown: 'Beta' })
      await settle()
      expect(indicator()?.dataset.show).toBe('true')
      first.dispose()
      expect(indicator()?.dataset.show).toBe('false')

      const second = crepe.editor.action(createAgentSession({ mode: 'review' }))
      await second.call('insert_blocks', { after: 'b1', markdown: 'Gamma' })
      await settle()
      expect(indicator()?.dataset.show).toBe('true')
      expect(indicator()?.dataset.count).toBe('1')
      second.dispose()
      expect(indicator()?.dataset.show).toBe('false')
    } finally {
      await crepe.destroy()
    }
  })

  test('is removed with the editor', async () => {
    const { crepe, indicator } = await setup('Alpha')
    const session = crepe.editor.action(createAgentSession({ mode: 'review' }))
    await session.call('insert_blocks', { after: 'b1', markdown: 'Beta' })
    await settle()
    const panel = indicator()!
    expect(panel.isConnected).toBe(true)
    await crepe.destroy()
    expect(panel.isConnected).toBe(false)
  })

  test('does not show in the direct mode', async () => {
    const { crepe, indicator } = await setup('Alpha')
    try {
      const session = crepe.editor.action(
        createAgentSession({ mode: 'direct' })
      )
      await session.call('insert_blocks', { after: 'b1', markdown: 'Beta' })
      await settle()
      expect(crepe.getMarkdown()).toBe('Alpha\n\nBeta\n')
      expect(indicator()?.dataset.show).toBe('false')
      session.dispose()
    } finally {
      await crepe.destroy()
    }
  })

  test('can be turned off', async () => {
    const { crepe, indicator } = await setup('Alpha', { agentPending: false })
    try {
      const session = crepe.editor.action(
        createAgentSession({ mode: 'review' })
      )
      await session.call('insert_blocks', { after: 'b1', markdown: 'Beta' })
      await settle()
      expect(session.pending).toHaveLength(1)
      expect(indicator()).toBeNull()
      session.dispose()
    } finally {
      await crepe.destroy()
    }
  })

  test('takes the texts and the icons of the config', async () => {
    const { crepe, indicator, button } = await setup('Alpha', {
      agentPending: {
        label: (count) => `${count} staged`,
        reviewLabel: 'Show',
        discardLabel: 'Drop',
        reviewIcon: '<svg data-icon="review"></svg>',
      },
    })
    try {
      const session = crepe.editor.action(
        createAgentSession({ mode: 'review' })
      )
      await session.call('insert_blocks', { after: 'b1', markdown: 'Beta' })
      await settle()
      const panel = indicator()!
      expect(
        panel.querySelector('.milkdown-ai-agent-pending-text')?.textContent
      ).toBe('1 staged')
      const review = button(panel, 'milkdown-ai-agent-pending-btn-review')!
      expect(review.textContent?.trim()).toBe('Show')
      expect(review.querySelector('[data-icon="review"]')).not.toBeNull()
      expect(
        button(
          panel,
          'milkdown-ai-agent-pending-btn-discard'
        )!.textContent?.trim()
      ).toBe('Drop')
      session.dispose()
    } finally {
      await crepe.destroy()
    }
  })

  test('follows the locale of the editor', async () => {
    const { crepe, indicator } = await setup('Alpha')
    try {
      const session = crepe.editor.action(
        createAgentSession({ mode: 'review' })
      )
      await session.call('insert_blocks', { after: 'b1', markdown: 'Beta' })
      await settle()
      crepe.setLocale({
        'ai.pendingChange': 'One change',
        'ai.review': 'Check',
      })
      const panel = indicator()!
      expect(
        panel.querySelector('.milkdown-ai-agent-pending-text')?.textContent
      ).toBe('One change')
      expect(
        panel
          .querySelector('.milkdown-ai-agent-pending-btn-review')
          ?.textContent?.trim()
      ).toBe('Check')
      session.dispose()
    } finally {
      await crepe.destroy()
    }
  })
})

describe('the review of an agent session', () => {
  async function stage(value = 'Alpha\n\nBeta') {
    const env = await setup(value, {
      provider: async function* () {
        yield 'unused'
      },
    })
    const session = env.crepe.editor.action(
      createAgentSession({ mode: 'review' })
    )
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await session.call('edit_block', {
      block: 'b2',
      old_text: 'Beta',
      new_text: 'Two',
    })
    await settle()
    return { ...env, session, results }
  }

  test('Review starts the review, and the panel shows without Retry', async () => {
    const { crepe, indicator, diffPanel, button, reviewing, session } =
      await stage()
    try {
      button(indicator(), 'milkdown-ai-agent-pending-btn-review')!.click()
      expect(reviewing()).toBe(true)
      expect(session.reviewing).toBe(true)
      expect(indicator()?.dataset.show).toBe('false')
      const panel = diffPanel()
      expect(panel.dataset.show).toBe('true')
      expect(panel.dataset.owner).toBe('agent')
      expect(button(panel, 'milkdown-ai-diff-actions-btn-retry')!.hidden).toBe(
        true
      )
      expect(button(panel, 'milkdown-ai-diff-actions-btn-accept')!.hidden).toBe(
        false
      )
      expect(button(panel, 'milkdown-ai-diff-actions-btn-reject')!.hidden).toBe(
        false
      )
      await settle()
      expect(indicator()?.dataset.show).toBe('false')
    } finally {
      await crepe.destroy()
    }
  })

  test('the panel shows for a commit of the host', async () => {
    const { crepe, diffPanel, session } = await stage()
    try {
      expect(session.commit()).toMatchObject({ status: 'review' })
      expect(diffPanel().dataset.show).toBe('true')
      expect(diffPanel().dataset.owner).toBe('agent')
    } finally {
      await crepe.destroy()
    }
  })

  test('Accept all ends the review, and the session emits review', async () => {
    const { crepe, diffPanel, button, reviewing, session, results, indicator } =
      await stage()
    try {
      session.commit()
      button(diffPanel(), 'milkdown-ai-diff-actions-btn-accept')!.click()
      expect(reviewing()).toBe(false)
      expect(diffPanel().dataset.show).toBe('false')
      expect(diffPanel().dataset.owner).toBe('')
      await settle()
      expect(results).toHaveLength(1)
      expect(results[0]!.end).toBe('resolved')
      expect(results[0]!.changes[0]!.status).toBe('accepted')
      expect(crepe.getMarkdown()).toBe('Alpha\n\nTwo\n')
      expect(indicator()?.dataset.show).toBe('false')
    } finally {
      await crepe.destroy()
    }
  })

  test('Reject all ends the review, and the session emits review', async () => {
    const { crepe, diffPanel, button, reviewing, session, results } =
      await stage()
    try {
      session.commit()
      button(diffPanel(), 'milkdown-ai-diff-actions-btn-reject')!.click()
      expect(reviewing()).toBe(false)
      await settle()
      expect(results).toHaveLength(1)
      expect(results[0]!.changes[0]!.status).toBe('rejected')
      expect(crepe.getMarkdown()).toBe('Alpha\n\nBeta\n')
    } finally {
      await crepe.destroy()
    }
  })

  test('Mod-Enter accepts all changes', async () => {
    const { crepe, view, reviewing, session } = await stage()
    try {
      session.commit()
      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(true)
      expect(reviewing()).toBe(false)
      expect(crepe.getMarkdown()).toBe('Alpha\n\nTwo\n')
    } finally {
      await crepe.destroy()
    }
  })
})

describe('the agent session and the other diff reviews', () => {
  async function stage(
    provider = vi.fn(async function* () {
      yield 'Changed'
    })
  ) {
    const env = await setup('Alpha\n\nBeta', { provider })
    const session = env.crepe.editor.action(
      createAgentSession({ mode: 'review' })
    )
    return { ...env, session, provider }
  }

  test('runAICmd still shows Retry', async () => {
    const { crepe, view, diffPanel, button, reviewing, session } = await stage()
    try {
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 6))
      )
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await settle()
      expect(reviewing()).toBe(true)
      expect(session.reviewing).toBe(false)
      const panel = diffPanel()
      expect(panel.dataset.show).toBe('true')
      expect(panel.dataset.owner).toBe('ai')
      expect(button(panel, 'milkdown-ai-diff-actions-btn-retry')!.hidden).toBe(
        false
      )
    } finally {
      await crepe.destroy()
    }
  })

  test('runAICmd does not run during the review of the agent', async () => {
    const { crepe, session, diffPanel, provider } = await stage()
    try {
      await session.call('edit_block', {
        block: 'b2',
        old_text: 'Beta',
        new_text: 'Two',
      })
      session.commit()
      expect(
        crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      ).toBe(false)
      await settle()
      expect(provider).not.toHaveBeenCalled()
      expect(diffPanel().dataset.owner).toBe('agent')
    } finally {
      await crepe.destroy()
    }
  })

  test('commit is busy during the review of runAICmd', async () => {
    const { crepe, view, session, diffPanel, button, indicator } = await stage()
    try {
      await session.call('edit_block', {
        block: 'b2',
        old_text: 'Beta',
        new_text: 'Two',
      })
      await settle()
      expect(indicator()?.dataset.show).toBe('true')
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 6))
      )
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await settle()
      expect(diffPanel().dataset.owner).toBe('ai')
      // The indicator hides while a review is active.
      expect(indicator()?.dataset.show).toBe('false')

      expect(session.commit()).toEqual({ status: 'busy' })
      expect(session.reviewing).toBe(false)
      expect(diffPanel().dataset.owner).toBe('ai')
      expect(
        button(diffPanel(), 'milkdown-ai-diff-actions-btn-retry')!.hidden
      ).toBe(false)

      // The pending changes stay, and the indicator comes back after the
      // review.
      button(diffPanel(), 'milkdown-ai-diff-actions-btn-reject')!.click()
      expect(indicator()?.dataset.show).toBe('true')
      expect(indicator()?.dataset.count).toBe('1')
    } finally {
      await crepe.destroy()
    }
  })

  test('a manual review with pending changes gets no panel', async () => {
    const { crepe, view, session, diffPanel, indicator, reviewing } =
      await stage()
    try {
      await session.call('edit_block', {
        block: 'b2',
        old_text: 'Beta',
        new_text: 'Two',
      })
      await settle()
      crepe.editor.action((ctx) => {
        ctx.get(commandsCtx).call(startDiffReviewCmd.key, 'Other')
      })
      expect(reviewing()).toBe(true)
      expect(session.reviewing).toBe(false)
      expect(diffPanel().dataset.show).toBe('false')
      expect(indicator()?.dataset.show).toBe('false')
      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(false)
      expect(session.commit()).toEqual({ status: 'busy' })
    } finally {
      await crepe.destroy()
    }
  })
})

describe('the agent session during streaming', () => {
  /// A provider that yields one chunk, then waits until `finish` runs.
  function heldProvider() {
    let finish = () => {}
    const done = new Promise<void>((resolve) => (finish = resolve))
    const provider = async function* () {
      yield 'Changed'
      await done
    }
    return { provider, finish: () => finish() }
  }

  async function stage() {
    const held = heldProvider()
    const env = await setup('Alpha\n\nBeta', { provider: held.provider })
    const session = env.crepe.editor.action(
      createAgentSession({ mode: 'review' })
    )
    await session.call('edit_block', {
      block: 'b2',
      old_text: 'Beta',
      new_text: 'Two',
    })
    await settle()
    env.view.dispatch(
      env.view.state.tr.setSelection(
        TextSelection.create(env.view.state.doc, 1, 6)
      )
    )
    return { ...env, session, finish: held.finish }
  }

  test('hides the indicator, and Review and commit do not start a review', async () => {
    const { crepe, view, session, indicator, button, diffPanel, finish } =
      await stage()
    try {
      expect(indicator()?.dataset.show).toBe('true')
      crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await settle()
      expect(streamingPluginKey.getState(view.state)?.active).toBe(true)
      expect(indicator()?.dataset.show).toBe('false')

      // Before the first output, no review is active.
      button(indicator(), 'milkdown-ai-agent-pending-btn-review')!.click()
      expect(diffPluginKey.getState(view.state)?.active).toBeFalsy()
      expect(session.commit()).toEqual({ status: 'locked' })

      await vi.waitFor(() =>
        expect(diffPluginKey.getState(view.state)?.active).toBe(true)
      )
      const review = diffPluginKey.getState(view.state)
      button(indicator(), 'milkdown-ai-agent-pending-btn-review')!.click()
      expect(session.commit()).toEqual({ status: 'busy' })
      expect(diffPluginKey.getState(view.state)).toBe(review)
      expect(session.pending).toHaveLength(1)
      expect(session.reviewing).toBe(false)

      // The stream ends with its own review, and the user can accept it.
      finish()
      await settle()
      expect(diffPanel().dataset.owner).toBe('ai')
      button(diffPanel(), 'milkdown-ai-diff-actions-btn-accept')!.click()
      expect(diffPluginKey.getState(view.state)?.active).toBeFalsy()
      expect(crepe.getMarkdown()).toContain('Changed')
      // The pending change of the agent stays.
      expect(session.pending).toHaveLength(1)
      await settle()
      expect(indicator()?.dataset.show).toBe('true')
    } finally {
      await crepe.destroy()
    }
  })
})

describe('the owner of the diff review', () => {
  async function stage() {
    const env = await setup('Alpha\n\nBeta', {
      provider: async function* () {
        yield 'unused'
      },
    })
    const session = env.crepe.editor.action(
      createAgentSession({ mode: 'review' })
    )
    const results: AgentReviewResult[] = []
    session.on('review', (result) => results.push(result))
    await session.call('edit_block', {
      block: 'b2',
      old_text: 'Beta',
      new_text: 'Two',
    })
    session.commit()
    return { ...env, session, results }
  }

  test('is cleared when a new review takes the place of the agent review', async () => {
    const { crepe, view, session, results, diffPanel, reviewing } =
      await stage()
    try {
      expect(diffPanel().dataset.owner).toBe('agent')
      crepe.editor.action((ctx) => {
        ctx.get(commandsCtx).call(startDiffReviewCmd.key, 'Other')
      })
      expect(reviewing()).toBe(true)
      expect(session.reviewing).toBe(false)
      expect(diffPanel().dataset.owner).toBe('')
      expect(diffPanel().dataset.show).toBe('false')
      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(false)
      await settle()
      expect(results).toHaveLength(1)
      expect(results[0]!.end).toBe('interrupted')
    } finally {
      await crepe.destroy()
    }
  })

  test('stays after dispose, for the panel and for Mod-Enter', async () => {
    const { crepe, view, session, diffPanel, reviewing } = await stage()
    try {
      session.dispose()
      expect(diffPanel().dataset.owner).toBe('agent')
      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(true)
      expect(reviewing()).toBe(false)
      expect(crepe.getMarkdown()).toBe('Alpha\n\nTwo\n')
    } finally {
      await crepe.destroy()
    }
  })
})

describe('the agent session in a read-only editor', () => {
  test('hides Review, starts no review, and the panel does not accept', async () => {
    const { crepe, view, indicator, button, diffPanel, reviewing } =
      await setup('Alpha\n\nBeta')
    try {
      const session = crepe.editor.action(
        createAgentSession({ mode: 'review' })
      )
      await session.call('edit_block', {
        block: 'b2',
        old_text: 'Beta',
        new_text: 'Two',
      })
      await settle()
      crepe.setReadonly(true)
      const review = button(
        indicator(),
        'milkdown-ai-agent-pending-btn-review'
      )!
      expect(indicator()?.dataset.show).toBe('true')
      expect(review.hidden).toBe(true)
      expect(
        button(indicator(), 'milkdown-ai-agent-pending-btn-discard')!.hidden
      ).toBe(false)
      review.click()
      expect(reviewing()).toBe(false)

      // A commit of the host starts no review in a read-only editor.
      expect(session.commit()).toEqual({ status: 'locked' })
      expect(reviewing()).toBe(false)
      expect(session.pending).toHaveLength(1)

      // A review that is active when the editor becomes read-only cannot
      // be accepted from the panel.
      crepe.setReadonly(false)
      expect(session.commit()).toMatchObject({ status: 'review' })
      crepe.setReadonly(true)
      expect(diffPanel().dataset.owner).toBe('agent')
      const accept = button(diffPanel(), 'milkdown-ai-diff-actions-btn-accept')!
      expect(accept.disabled).toBe(true)
      accept.click()
      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(false)
      expect(reviewing()).toBe(true)
      expect(crepe.getMarkdown()).toBe('Alpha\n\nBeta\n')

      crepe.setReadonly(false)
      expect(accept.disabled).toBe(false)
    } finally {
      await crepe.destroy()
    }
  })
})

describe('the accessibility of the agent pending indicator', () => {
  test('has a name, and a status region that stays in the tree', async () => {
    const { crepe, host, indicator } = await setup('Alpha')
    try {
      const panel = indicator()!
      expect(panel.getAttribute('role')).toBe('group')
      expect(panel.getAttribute('aria-label')).toBe(
        'Pending changes of the agent'
      )
      expect(panel.querySelector('[aria-live]')).toBeNull()
      const status = host.querySelector<HTMLElement>(
        '.milkdown-ai-agent-pending-status'
      )!
      expect(status.getAttribute('role')).toBe('status')
      expect(panel.contains(status)).toBe(false)
      expect(status.textContent).toBe('')

      const session = crepe.editor.action(
        createAgentSession({ mode: 'review' })
      )
      await session.call('insert_blocks', { after: 'b1', markdown: 'Beta' })
      await settle()
      expect(status.textContent).toBe('1 pending change')
      session.discard()
      await settle()
      expect(status.textContent).toBe('')
      expect(status.isConnected).toBe(true)

      crepe.setLocale({ 'ai.pendingChangesGroup': 'Agent' })
      expect(panel.getAttribute('aria-label')).toBe('Agent')
      session.dispose()
    } finally {
      await crepe.destroy()
    }
  })
})

describe('the owner of the diff review across new plugin views', () => {
  /// Add a plugin with no effect through `state.reconfigure`, as the
  /// collab service does. ProseMirror then makes each plugin view again.
  function reconfigure(view: EditorView) {
    const extra = new Plugin({ key: new PluginKey('CREPE_TEST_EXTRA') })
    view.updateState(
      view.state.reconfigure({ plugins: [...view.state.plugins, extra] })
    )
  }

  async function stage() {
    const provider = vi.fn(async function* () {
      yield 'Changed'
    })
    const env = await setup('Alpha\n\nBeta', { provider })
    const session = env.crepe.editor.action(
      createAgentSession({ mode: 'review' })
    )
    const select = () =>
      env.view.dispatch(
        env.view.state.tr.setSelection(
          TextSelection.create(env.view.state.doc, 1, 6)
        )
      )
    const runAI = async () => {
      select()
      env.crepe.editor.action(callCommand(runAICmd.key, { instruction: 'go' }))
      await settle()
    }
    const commitAgent = async (oldText = 'Beta', newText = 'Two') => {
      const edit = await session.call('edit_block', {
        block: 'b2',
        old_text: oldText,
        new_text: newText,
      })
      expect(edit.ok).toBe(true)
      expect(session.commit()).toMatchObject({ status: 'review' })
    }
    const retry = () =>
      env.button(env.diffPanel(), 'milkdown-ai-diff-actions-btn-retry')!
    return { ...env, session, runAI, commitAgent, retry }
  }

  test('keeps the AI review after a reconfigure', async () => {
    const { crepe, view, diffPanel, reviewing, runAI, retry } = await stage()
    try {
      await runAI()
      expect(diffPanel().dataset.owner).toBe('ai')
      reconfigure(view)
      expect(reviewing()).toBe(true)
      expect(diffPanel().dataset.show).toBe('true')
      expect(diffPanel().dataset.owner).toBe('ai')
      expect(retry().hidden).toBe(false)
      expect(retry().disabled).toBe(false)
      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(true)
      expect(reviewing()).toBe(false)
      expect(crepe.getMarkdown()).toContain('Changed')
    } finally {
      await crepe.destroy()
    }
  })

  test('keeps the agent review after a reconfigure', async () => {
    const { crepe, view, diffPanel, reviewing, commitAgent, retry } =
      await stage()
    try {
      await commitAgent()
      reconfigure(view)
      expect(diffPanel().dataset.show).toBe('true')
      expect(diffPanel().dataset.owner).toBe('agent')
      expect(retry().hidden).toBe(true)
      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(true)
      expect(reviewing()).toBe(false)
      expect(crepe.getMarkdown()).toBe('Alpha\n\nTwo\n')
    } finally {
      await crepe.destroy()
    }
  })

  test('keeps the agent review after dispose and a reconfigure', async () => {
    const { crepe, view, diffPanel, session, commitAgent } = await stage()
    try {
      await commitAgent()
      session.dispose()
      reconfigure(view)
      expect(diffPanel().dataset.owner).toBe('agent')
      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(true)
      expect(crepe.getMarkdown()).toBe('Alpha\n\nTwo\n')
    } finally {
      await crepe.destroy()
    }
  })

  test('a manual review after a reconfigure does not take the owner', async () => {
    const { crepe, view, diffPanel, commitAgent } = await stage()
    try {
      await commitAgent()
      reconfigure(view)
      crepe.editor.action((ctx) => {
        ctx.get(commandsCtx).call(startDiffReviewCmd.key, 'Other')
      })
      expect(diffPanel().dataset.owner).toBe('')
      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(false)
    } finally {
      await crepe.destroy()
    }
  })

  test('a new state ends the review and its owner', async () => {
    const { crepe, view, diffPanel, reviewing, commitAgent } = await stage()
    try {
      await commitAgent()
      crepe.editor.action(replaceAll('New text', true))
      expect(reviewing()).toBe(false)
      expect(diffPanel().dataset.owner).toBe('')
      crepe.editor.action((ctx) => {
        ctx.get(commandsCtx).call(startDiffReviewCmd.key, 'Other')
      })
      expect(reviewing()).toBe(true)
      expect(diffPanel().dataset.owner).toBe('')
      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(false)
    } finally {
      await crepe.destroy()
    }
  })

  test('runAICmd after an agent review, and an agent review after runAICmd', async () => {
    const { crepe, view, diffPanel, runAI, commitAgent, retry } = await stage()
    try {
      await commitAgent()
      expect(diffPanel().dataset.owner).toBe('agent')
      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(true)
      await settle()

      await runAI()
      expect(diffPanel().dataset.owner).toBe('ai')
      expect(retry().hidden).toBe(false)
      expect(dispatchKeyDown(view, 'Enter', { metaKey: true })).toBe(true)
      await settle()
      expect(diffPanel().dataset.owner).toBe('')

      await commitAgent('Two', 'Three')
      expect(diffPanel().dataset.owner).toBe('agent')
      expect(retry().hidden).toBe(true)
    } finally {
      await crepe.destroy()
    }
  })
})

describe('the ignore attrs of two editors', () => {
  test('are not the same arrays', async () => {
    const first = await setup('A')
    const second = await setup('A')
    try {
      const ofEditor = (crepe: Crepe) => ({
        agent: crepe.editor.ctx.get(agentConfig.key).ignoreAttrs!,
        diff: crepe.editor.ctx.get(diffConfig.key).ignoreAttrs!,
        streaming: crepe.editor.ctx.get(streamingConfig.key).ignoreAttrs!,
      })
      const a = ofEditor(first.crepe)
      const b = ofEditor(second.crepe)
      for (const name of ['agent', 'diff', 'streaming'] as const) {
        expect(a[name]).toEqual(b[name])
        expect(a[name]).not.toBe(b[name])
        expect(a[name].bullet_list).not.toBe(b[name].bullet_list)
      }
      // The agent and the diff of one editor do not share them either.
      expect(a.agent).not.toBe(a.diff)
      a.agent.bullet_list!.push('changed')
      expect(b.agent.bullet_list).toEqual(['marker'])
      expect(a.diff.bullet_list).toEqual(['marker'])
    } finally {
      await first.crepe.destroy()
      await second.crepe.destroy()
    }
  })

  test('keep an explicit value of the config', async () => {
    const ignoreAttrs = { heading: ['level'] }
    const { crepe } = await setup('A', { agent: { ignoreAttrs } })
    try {
      expect(crepe.editor.ctx.get(agentConfig.key).ignoreAttrs).toBe(
        ignoreAttrs
      )
    } finally {
      await crepe.destroy()
    }
  })
})
