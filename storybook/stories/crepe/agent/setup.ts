import type { Extension } from '@codemirror/state'
import type { AgentSession } from '@milkdown/kit/plugin/agent'

import { Crepe } from '@milkdown/crepe'
import all from '@milkdown/crepe/theme/common/style.css?inline'
import { editorViewCtx } from '@milkdown/kit/core'
import {
  createAgentSession,
  formatReviewResult,
  proseHistoryAdapter,
  resolveBlockRef,
} from '@milkdown/kit/plugin/agent'

import type { AgentScriptEntry } from './scripted-agent'
import type { AgentScriptUser } from './scripts'

import { injectMarkdown, wrapInShadow } from '../../utils/shadow'
import localStyle from '../style.css?inline'
import panelStyle from './panel.css?inline'
import { runAgentScript } from './scripted-agent'
import { agentDocument, agentScripts } from './scripts'

export interface AgentArgs {
  readonly: boolean
  /// The time in milliseconds before each step of the script.
  delay: number
}

interface AgentSetupConfig {
  args: AgentArgs
  style: string
  theme: Extension
  dark: boolean
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  el.className = className
  if (text !== undefined) el.textContent = text
  return el
}

/// A Crepe editor with the AI feature, and a side panel that plays a
/// script of tool calls against an agent session. The pending indicator
/// and the diff actions panel are the UI of Crepe.
export function setupAgent({ args, style, theme, dark }: AgentSetupConfig) {
  const { wrapper, root } = wrapInShadow([all, style, localStyle, panelStyle])
  wrapper.classList.add('agent-story')
  wrapper.dataset.theme = dark ? 'dark' : 'light'

  const main = element('div', 'agent-main')
  const crepeRoot = element('div', 'agent-editor')
  const markdownContainer = element('div', 'markdown-container')
  main.append(crepeRoot, markdownContainer)

  const panel = element('aside', 'agent-panel')
  panel.setAttribute('aria-label', 'Scripted agent')
  const title = element('h2', 'agent-panel-title', 'Scripted agent')
  const intro = element(
    'p',
    'agent-panel-hint',
    'No model and no network: the panel plays a fixed list of tool calls against the session, and shows the text that the model reads.'
  )

  const picker = element('select', 'agent-panel-select')
  picker.setAttribute('aria-label', 'Script')
  for (const script of agentScripts) {
    const option = document.createElement('option')
    option.value = script.id
    option.textContent = script.title
    picker.appendChild(option)
  }
  const description = element('p', 'agent-panel-description')

  const actions = element('div', 'agent-panel-actions')
  const runBtn = element('button', 'agent-panel-run', 'Run')
  runBtn.type = 'button'
  const resetBtn = element('button', 'agent-panel-reset', 'Reset')
  resetBtn.type = 'button'
  actions.append(runBtn, resetBtn)

  const status = element('dl', 'agent-panel-status')
  const modeValue = element('dd', '', 'none')
  const stateValue = element('dd', '', 'idle')
  status.append(
    element('dt', '', 'Session mode'),
    modeValue,
    element('dt', '', 'Run'),
    stateValue
  )

  const logTitle = element('h3', 'agent-panel-subtitle', 'Tool calls')
  const log = element('ol', 'agent-panel-log')
  const reviewTitle = element('h3', 'agent-panel-subtitle', 'Review result')
  const review = element(
    'pre',
    'agent-panel-review',
    'The text of formatReviewResult shows here when a review ends.'
  )

  panel.append(
    title,
    intro,
    picker,
    description,
    actions,
    status,
    logTitle,
    log,
    reviewTitle,
    review
  )

  const layout = element('div', 'agent-layout')
  layout.append(main, panel)
  wrapper.appendChild(layout)

  const current = () =>
    agentScripts.find((script) => script.id === picker.value) ??
    agentScripts[0]!
  const showDescription = () => {
    description.textContent = current().description
  }
  picker.addEventListener('change', showDescription)
  showDescription()

  const addEntry = (entry: AgentScriptEntry) => {
    const item = element('li', `agent-panel-entry agent-panel-${entry.kind}`)
    if (entry.kind === 'host') {
      item.appendChild(element('span', 'agent-panel-host', entry.text))
    } else {
      const head = element('div', 'agent-panel-call')
      head.append(
        element('code', 'agent-panel-tool', entry.tool),
        element('code', 'agent-panel-input', JSON.stringify(entry.input))
      )
      const result = element('pre', 'agent-panel-result', entry.text)
      result.dataset.ok = String(entry.ok)
      item.append(head, result)
    }
    log.appendChild(item)
    item.scrollIntoView({ block: 'nearest' })
  }

  // Make a new editor. A new editor has no undo history, so an undo
  // after Reset cannot bring back the changes of an earlier run.
  const createEditor = async () => {
    const crepe = new Crepe({
      root: crepeRoot,
      defaultValue: agentDocument,
      features: { [Crepe.Feature.AI]: true },
      featureConfigs: {
        [Crepe.Feature.CodeMirror]: { theme },
        // `history` has an effect only in the direct mode: each write of
        // the agent is one undo step.
        [Crepe.Feature.AI]: { agent: { history: proseHistoryAdapter } },
      },
    })
    injectMarkdown(agentDocument, markdownContainer)
    crepe
      .on((listener) => {
        listener.markdownUpdated((_, markdown) => {
          injectMarkdown(markdown, markdownContainer)
        })
      })
      .setReadonly(args.readonly)
    await crepe.create()
    return crepe
  }

  let editor: Promise<Crepe> = createEditor()
  let session: AgentSession | null = null
  let controller: AbortController | null = null

  const userOf = (crepe: Crepe): AgentScriptUser => ({
    type: (ref, text) =>
      crepe.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx)
        const block = resolveBlockRef(view.state, ref)
        if (!block) throw new Error(`The editor has no block ${ref}.`)
        // The end of the content of a textblock.
        const end = block.pos + block.node.nodeSize - 1
        view.dispatch(view.state.tr.insertText(text, end))
      }),
  })

  // Stop the run, close the session, and make the editor again with the
  // document of the story. The session, the review and the undo history
  // go with the old editor.
  const reset = async () => {
    controller?.abort()
    controller = null
    session?.dispose()
    session = null
    log.replaceChildren()
    review.textContent =
      'The text of formatReviewResult shows here when a review ends.'
    modeValue.textContent = 'none'
    stateValue.textContent = 'idle'
    const previous = editor
    editor = previous
      .then((crepe) => crepe.destroy())
      .catch(console.error)
      .then(() => {
        crepeRoot.replaceChildren()
        return createEditor()
      })
    return editor
  }

  const run = async () => {
    const crepe = await reset()
    const script = current()
    const own = new AbortController()
    controller = own
    const active = crepe.editor.action(
      createAgentSession({ mode: script.mode })
    )
    session = active
    modeValue.textContent = script.mode
    active.on('review', (result) => {
      review.textContent = formatReviewResult(result)
    })
    stateValue.textContent = 'running'
    try {
      await runAgentScript(active, script.steps(userOf(crepe)), {
        delay: args.delay,
        onEntry: addEntry,
        signal: own.signal,
      })
      if (own.signal.aborted) return
      // Crepe hides Review in a read-only editor.
      stateValue.textContent =
        script.mode === 'review' && active.pending.length > 0 && !args.readonly
          ? 'done: click Review in the editor'
          : 'done'
    } catch (error) {
      stateValue.textContent = `failed: ${error instanceof Error ? error.message : String(error)}`
      console.error(error)
    }
  }

  runBtn.addEventListener('click', () => void run())
  resetBtn.addEventListener('click', () => void reset())

  editor.catch(console.error)
  return root
}
