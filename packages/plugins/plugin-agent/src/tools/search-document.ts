import type { JSONSchema } from '../types'
import type { Block, ToolFactory } from './context'

import {
  checkBoolean,
  checkInteger,
  checkObject,
  checkString,
} from '../__internal__/input'
import { ok } from '../__internal__/result'
import { cutText, dataDescription, formatMarker, formatResult } from '../format'
import { getBlocks, invalidInput } from './context'

const name = 'search_document'

/// The default and the maximum of `limit`.
const defaultLimit = 20
const maxLimit = 100
/// The number of characters of context on each side of a match.
const contextChars = 40
/// The maximum number of characters of a match in the result.
const matchChars = 200

/// The time budget of one search, in milliseconds.
///
/// A regular expression from a model can backtrack for a very long time,
/// such as `(a+)+$`. JavaScript cannot stop a running `RegExp.exec`. Thus
/// the search checks the time after each match and before each block,
/// and stops when it is over the budget. The result then says that it is
/// incomplete and names the block where it stopped. One `exec` on one
/// block can still run for longer than the budget. Only a worker can stop
/// it, and this package does not use one. The package does not try to
/// find slow patterns before it runs them.
const searchTimeLimit = 200

const properties = {
  query: {
    type: 'string',
    minLength: 1,
    maxLength: 1000,
    description:
      'The text to find. With "regex": true, a JavaScript regular expression without the slashes and without flags. The search adds the flags g and i.',
  },
  regex: {
    type: 'boolean',
    default: false,
    description:
      'When true, "query" is a regular expression. The default is false: "query" is plain text.',
  },
  limit: {
    type: 'integer',
    minimum: 1,
    maximum: maxLimit,
    default: defaultLimit,
    description: `The maximum number of matches in the result. The default is ${defaultLimit}. The maximum is ${maxLimit}.`,
  },
} satisfies Record<string, JSONSchema>

const inputSchema: JSONSchema = {
  type: 'object',
  properties,
  required: ['query'],
  additionalProperties: false,
}

interface Hit {
  readonly block: Block
  readonly markdown: string
  readonly index: number
  readonly text: string
}

/// The tool that finds text in the markdown of the blocks.
export const searchDocument: ToolFactory = (context) => ({
  name,
  readOnly: true,
  inputSchema,
  description: [
    'Search the document for plain text or a regular expression. The search ignores case.',
    'The search looks in the Markdown of each top-level block, the same Markdown that read_document returns. Thus a match can include Markdown syntax, such as ** or [text](url), and you can copy a match exactly.',
    'A match cannot go across two blocks. An empty match does not count.',
    'A regular expression runs with the flags g and i only. There is no u flag, so \\p{...} does not work. ^ and $ match the start and the end of a block, not of a line.',
    `Each line of the result has the ref of a block, such as ${formatMarker('b7')}, then the match and some context around it. The match and the context are JSON strings. A … outside a string shows that the context continues.`,
    'Call read_document with the ref to read the full block.',
    `The search checks the time between matches and between blocks, and stops after ${searchTimeLimit} ms. Then the result says that it is incomplete. A slow pattern on one large block can take longer than this.`,
    dataDescription,
  ].join(' '),
  run: (raw) => {
    const input = checkObject(raw, inputSchema)
    if (!input.ok) return invalidInput(name, input.error)
    const query = checkString(input.value, 'query', properties.query)
    if (!query.ok) return invalidInput(name, query.error)
    const regex = checkBoolean(input.value, 'regex')
    if (!regex.ok) return invalidInput(name, regex.error)
    const limit = checkInteger(input.value, 'limit', properties.limit)
    if (!limit.ok) return invalidInput(name, limit.error)

    // `checkObject` makes sure that `query` is set.
    const text = query.value!
    const isRegex = regex.value ?? false
    const max = limit.value ?? defaultLimit

    let pattern: RegExp
    try {
      pattern = new RegExp(isRegex ? text : escapeRegExp(text), 'gi')
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      return invalidInput(
        name,
        `"query" is not a valid regular expression: ${reason}. Fix the expression, or set "regex" to false to search for plain text.`
      )
    }

    const blocks = getBlocks(context.getState())
    const hits: Hit[] = []
    let more = false
    let stoppedAt: Block | undefined
    const start = Date.now()
    const overTime = () => Date.now() - start > searchTimeLimit

    search: for (const block of blocks) {
      if (overTime()) {
        stoppedAt = block
        break
      }
      const markdown = context.serializeBlock(block.node)
      pattern.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = pattern.exec(markdown))) {
        if (match[0] === '') {
          // An empty match does not move `lastIndex`. Move it, or the
          // loop does not end.
          pattern.lastIndex++
        } else if (hits.length >= max) {
          more = true
          break search
        } else {
          hits.push({ block, markdown, index: match.index, text: match[0] })
        }
        if (overTime()) {
          // The rest of this block is not searched.
          stoppedAt = block
          break search
        }
      }
    }

    const description = isRegex
      ? `the regular expression ${JSON.stringify(text)}`
      : `the text ${JSON.stringify(text)}`
    const status: string[] = []
    const lines: string[] = []
    const shown: Block[] = []
    // The blocks with a context that has all of their markdown.
    const full = new Set<Block>()
    let used = 0
    let cutAt: number | undefined
    for (const [i, hit] of hits.entries()) {
      const { line, complete } = formatHit(hit)
      if (used + line.length + 1 > context.maxReadChars) {
        cutAt = i
        break
      }
      lines.push(line)
      used += line.length + 1
      if (shown[shown.length - 1] !== hit.block) shown.push(hit.block)
      if (complete) full.add(hit.block)
    }
    context.markRead(full, { full: true })
    context.markRead(
      shown.filter((block) => !full.has(block)),
      { full: false }
    )

    if (hits.length === 0) {
      status.push(`No match for ${description}.`)
      pattern.lastIndex = 0
      if (isRegex && pattern.test('')) {
        status.push(
          'The expression can match empty text, and an empty match does not count. Change the expression so that it matches at least one character.'
        )
      }
    } else {
      status.push(
        `${count(lines.length, 'match', 'matches')} in ${count(shown.length, 'block', 'blocks')} for ${description}.`
      )
    }
    if (cutAt !== undefined)
      status.push(
        `The result stopped at the limit of ${context.maxReadChars} characters. ${hits.length - cutAt} more matches are not shown. Use a more specific query.`
      )
    else if (more)
      status.push(
        `There are more matches. Use a more specific query, or a higher "limit" (the maximum is ${maxLimit}).`
      )
    if (stoppedAt)
      status.push(
        `The search stopped after ${searchTimeLimit} ms in block ${stoppedAt.ref}. The result is incomplete: block ${stoppedAt.ref} and the blocks after it are not fully searched. Use a simpler query.`
      )

    return ok(formatResult(status, lines.join('\n')))
  },
})

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function count(value: number, one: string, many: string) {
  return `${value} ${value === 1 ? one : many}`
}

/// Format one match: the ref, the match, and the context around it.
/// `complete` is true when the context has all of the markdown of the
/// block.
function formatHit(hit: Hit): { line: string; complete: boolean } {
  const { markdown, index, text } = hit
  const matchShown = cutText(text, matchChars)
  const matchCut = matchShown.length < text.length
  const beforeStart = Math.max(0, index - contextChars)
  const before = markdown.slice(beforeStart, index)
  const afterEnd = index + text.length + contextChars
  const after = matchCut ? '' : markdown.slice(index + text.length, afterEnd)
  const open = beforeStart > 0 ? '…' : ''
  const close = matchCut || afterEnd < markdown.length ? '…' : ''
  const matchPart = `${JSON.stringify(matchShown)}${matchCut ? `… (${text.length} characters)` : ''}`
  return {
    line: `${formatMarker(hit.block.ref)} match ${matchPart}, context ${open}${JSON.stringify(before + matchShown + after)}${close}`,
    complete: !open && !close,
  }
}
