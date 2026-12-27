import type { InitializeConfig, Mermaid } from 'mermaid'

import { escapeHtml } from '../../utils/html'

/// The class of the element that holds a diagram, or the error of a
/// diagram that is not valid.
export const mermaidClass = 'milkdown-mermaid'
/// The class of a diagram that takes the colors of the Crepe theme.
export const mermaidThemedClass = 'milkdown-mermaid-themed'
/// The class of the error of a diagram that is not valid.
export const mermaidErrorClass = 'milkdown-mermaid-error'

let loading: Promise<Mermaid> | undefined

/// Mermaid is large, so it is loaded at the first diagram, not with the
/// editor. A failed load is tried again at the next diagram.
function loadMermaid(): Promise<Mermaid> {
  loading ??= import('mermaid').then(
    (module) => module.default,
    (error: unknown) => {
      loading = undefined
      throw error
    }
  )
  return loading
}

// Each render gets its own id. Two diagrams on one page with the same id
// share the ids of their markers and gradients, and draw each other's.
let renderCount = 0

/// Render the text of a mermaid code block. The promise gives the HTML of
/// the diagram, or the HTML of the error when the text is not valid. It
/// does not reject.
export async function renderMermaid(
  content: string,
  config: InitializeConfig = {}
): Promise<string> {
  const id = `milkdown-mermaid-${++renderCount}`
  // Without a theme of the host, the diagram uses the `base` theme. Its
  // colors come from `--mermaid-*` variables that the Crepe theme sets.
  // So the diagram follows the Crepe theme, also a dark one.
  const themed = config.theme === undefined
  try {
    const mermaid = await loadMermaid()
    const { svg } = await mermaid.render(id, content, {
      config: themed ? { ...config, theme: 'base' } : config,
    })
    const className = themed
      ? `${mermaidClass} ${mermaidThemedClass}`
      : mermaidClass
    return `<div class="${className}">${svg}</div>`
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return `<pre class="${mermaidClass} ${mermaidErrorClass}">${escapeHtml(message)}</pre>`
  }
}
