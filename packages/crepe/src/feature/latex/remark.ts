import type { Ctx } from '@milkdown/kit/ctx'
import type { Node } from '@milkdown/kit/transformer'

import { remarkStringifyOptionsCtx } from '@milkdown/kit/core'
import { $remark } from '@milkdown/kit/utils'
import remarkMath from 'remark-math'
import { visit } from 'unist-util-visit'

import { withMeta } from '../../utils'

export const remarkMathPlugin = $remark<'remarkMath', undefined>(
  'remarkMath',
  () => remarkMath
)

withMeta(remarkMathPlugin.plugin, {
  displayName: 'Remark<remarkMath>',
  group: 'Latex',
})

withMeta(remarkMathPlugin.options, {
  displayName: 'RemarkConfig<remarkMath>',
  group: 'Latex',
})

function visitMathBlock(ast: Node) {
  return visit(
    ast,
    'math',
    (
      node: Node & { value: string },
      index: number,
      parent: Node & { children: Node[] }
    ) => {
      const { value } = node as Node & { value: string }
      const newNode = {
        type: 'code',
        lang: 'LaTeX',
        value,
        // Keep the place in the markdown text, so the block can be told
        // apart from the text around it.
        position: node.position,
      }
      parent.children.splice(index, 1, newNode)
    }
  )
}

/// Turn math block into code block with language LaTeX.
export const remarkMathBlockPlugin = $remark(
  'remarkMathBlock',
  () => () => visitMathBlock
)

withMeta(remarkMathBlockPlugin.plugin, {
  displayName: 'Remark<remarkMathBlock>',
  group: 'Latex',
})

withMeta(remarkMathBlockPlugin.options, {
  displayName: 'RemarkConfig<remarkMathBlock>',
  group: 'Latex',
})

const DOLLAR_SIGN = 36

// The pandoc rule for inline math: the opening `$` must be followed by a
// non-space, the closing `$` must be preceded by a non-space and must not be
// followed by a digit. This keeps prices such as "$5 and $10" from becoming
// math.
function isInlineMath(source: string, next: number | null) {
  // The rule is only for a single `$`.
  if (source[1] === '$') return true

  const isDigit = next != null && next >= 48 && next <= 57
  return !/^\$\s|\s\$$/.test(source) && !isDigit
}

/// Keep inline math that does not follow the pandoc rule as plain text.
/// The parser rejects such math, so it still reads the markdown between the
/// two `$`, as in `$5 and **$10**`.
export const remarkInlineMathGuardPlugin = $remark(
  'remarkInlineMathGuard',
  () =>
    function () {
      const { micromarkExtensions = [] } = this.data()
      micromarkExtensions.forEach((extension, i) => {
        const mathText = extension.text?.[DOLLAR_SIGN]
        if (!mathText || Array.isArray(mathText)) return
        if (mathText.name !== 'mathText') return

        const tokenize: typeof mathText.tokenize = function (effects, ok, nok) {
          const start = this.now()
          const guard: typeof ok = (next) => {
            const source = this.sliceSerialize({ start, end: this.now() })
            return isInlineMath(source, next) ? ok(next) : nok(next)
          }
          return mathText.tokenize.call(this, effects, guard, nok)
        }
        micromarkExtensions[i] = {
          ...extension,
          text: { ...extension.text, [DOLLAR_SIGN]: { ...mathText, tokenize } },
        }
      })
    }
)

withMeta(remarkInlineMathGuardPlugin.plugin, {
  displayName: 'Remark<remarkInlineMathGuard>',
  group: 'Latex',
})

withMeta(remarkInlineMathGuardPlugin.options, {
  displayName: 'RemarkConfig<remarkInlineMathGuard>',
  group: 'Latex',
})

/// Write a digit that directly follows inline math as a character reference.
/// The guard reads `$x$2` as text, so math followed by a digit is saved as
/// `$x$&#x32;`. It loads back as the same math and the same digit.
export function inlineMathStringifyConfig(ctx: Ctx) {
  ctx.update(remarkStringifyOptionsCtx, (prev) => {
    const text = prev.handlers?.text
    return {
      ...prev,
      handlers: {
        ...prev.handlers,
        text: (node, parent, state, info) => {
          const value = text
            ? text(node, parent, state, info)
            : state.safe(node.value, info)
          if (!/^\d/.test(value)) return value

          const siblings = parent?.children ?? []
          const before = siblings[siblings.indexOf(node) - 1]
          if (before?.type !== 'inlineMath') return value

          const reference = `&#x${value.charCodeAt(0).toString(16)};`
          return reference + value.slice(1)
        },
      },
    }
  })
}
