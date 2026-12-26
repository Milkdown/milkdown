import type { JSONSchema } from '../types'
import type { Block, ToolFactory } from './context'

import { checkInteger, checkObject, checkString } from '../__internal__/input'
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

const properties = {
  query: {
    type: 'string',
    minLength: 1,
    maxLength: 1000,
    description:
      'The plain text to find. Characters such as * . ( and [ have no special meaning.',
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
    'Search the document for plain text. The search ignores case.',
    'The search looks in the Markdown of each top-level block, the same Markdown that read_document returns. Thus a match can include Markdown syntax, such as ** or [text](url), and you can copy a match exactly.',
    'A match cannot go across two blocks.',
    `Each line of the result has the ref of a block, such as ${formatMarker('b7')}, then the match and some context around it. The match and the context are JSON strings. A … outside a string shows that the context continues.`,
    'Call read_document with the ref to read the full block.',
    dataDescription,
  ].join(' '),
  run: (raw) => {
    const input = checkObject(raw, inputSchema)
    if (!input.ok) return invalidInput(name, input.error)
    const query = checkString(input.value, 'query', properties.query)
    if (!query.ok) return invalidInput(name, query.error)
    const limit = checkInteger(input.value, 'limit', properties.limit)
    if (!limit.ok) return invalidInput(name, limit.error)

    // `checkObject` makes sure that `query` is set.
    const text = query.value!
    const max = limit.value ?? defaultLimit

    // The query is escaped, so no character of it has a special meaning.
    // The flags i and u ignore case one code point at a time, also for a
    // letter outside the basic plane. The match is in the original
    // markdown. Thus the index and the text of a match are correct also
    // when the lower case of a character has a different length, such as
    // "İ".
    const pattern = new RegExp(escapeRegExp(text), 'giu')

    const state = context.getState()
    const blocks = getBlocks(state)
    const hits: Hit[] = []
    let more = false

    search: for (const block of blocks) {
      const markdown = context.serializeBlock(state.doc, block.index)
      for (const match of markdown.matchAll(pattern)) {
        if (hits.length >= max) {
          more = true
          break search
        }
        hits.push({ block, markdown, index: match.index, text: match[0] })
      }
    }

    const description = `the text ${JSON.stringify(text)}`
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

    return ok(formatResult(status, lines.join('\n')))
  },
})

/// Escape each syntax character of a regular expression, so that the
/// pattern matches `text` as it is. The flag u allows an escape of a
/// syntax character only, and this function escapes no other character.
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
