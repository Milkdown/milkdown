import type { JSONSchema } from '../types'
import type { ToolFactory } from './context'

import { checkObject, checkString } from '../__internal__/input'
import { fail } from '../__internal__/result'
import { dataDescription, formatResult } from '../format'
import { findBlock, getBlocks, invalidInput } from './context'
import {
  checkApproved,
  checkWriteSize,
  commitWrite,
  countBlocks,
  fitBlocks,
  invalidRefs,
  lockedDescription,
  parseBlocks,
  readsBack,
  refList,
  replaceBlocks,
  showBlocks,
  storedForm,
  writeResultDescription,
  unchangedResult,
} from './write'

const name = 'edit_block'

/// The tool that replaces a text in the markdown of one block.
export const editBlock: ToolFactory = (context) => {
  const properties = {
    block: {
      type: 'string',
      description: 'The ref of the block to change, such as "b7".',
    },
    old_text: {
      type: 'string',
      minLength: 1,
      description:
        'The text to replace. Copy it exactly from the Markdown of the block, with the Markdown syntax. It must occur exactly once in the block.',
    },
    new_text: {
      type: 'string',
      maxLength: context.maxWriteChars,
      description: `The text that replaces old_text. Use an empty string to remove old_text. The maximum is ${context.maxWriteChars} characters.`,
    },
  } satisfies Record<string, JSONSchema>
  const inputSchema: JSONSchema = {
    type: 'object',
    properties,
    required: ['block', 'old_text', 'new_text'],
    additionalProperties: false,
  }

  return {
    name,
    readOnly: false,
    inputSchema,
    description: [
      'Change a part of one top-level block: replace old_text with new_text in the Markdown of the block.',
      'The Markdown of a block is the same that read_document shows after the marker line of the block. The marker line is not part of it.',
      'old_text must occur exactly once in the block. Include enough text around the change to make it unique.',
      'Use this tool for most changes. It is better than replace_blocks for a change inside a block. It does not need an earlier read, because the tool finds old_text in the current content of the block.',
      'new_text can add blocks, for example after a blank line. Then the block with the old content keeps the ref when it is still there, and the other blocks get new refs. The result lists the refs in document order. When the Markdown of the block becomes empty, the block is deleted.',
      'Some blocks cannot be changed in part, because their Markdown does not keep all of their content. Then the result is a parse_failed error with the Markdown of the block. To make the change, write the full block with replace_blocks.',
      writeResultDescription,
      'Errors: no_match means that old_text is not in the block. The error shows the current Markdown of the block. Copy old_text from it and call again. ambiguous_match means that old_text occurs more than once. Add more text around the change to old_text and call again.',
      lockedDescription,
      dataDescription,
    ].join(' '),
    run: (raw, _, approved) => {
      const input = checkObject(raw, inputSchema)
      if (!input.ok) return invalidInput(name, input.error)
      const block = checkString(input.value, 'block', properties.block)
      if (!block.ok) return invalidInput(name, block.error)
      const oldText = checkString(input.value, 'old_text', properties.old_text)
      if (!oldText.ok) return invalidInput(name, oldText.error)
      const newText = checkString(input.value, 'new_text', {})
      if (!newText.ok) return invalidInput(name, newText.error)
      // `checkObject` makes sure that the three properties are set.
      const search = oldText.value!
      const replacement = newText.value!
      const tooLarge = checkWriteSize(context, name, 'new_text', replacement)
      if (tooLarge) return tooLarge

      const state = context.getState()
      const blocks = getBlocks(state)
      const found = findBlock(blocks, name, 'block', block.value!)
      if (!found.ok) return found.result
      const target = found.block
      // The host allowed an edit of the content that it saw. When the
      // block changed while `canUse` waited, this content is gone.
      const moved = checkApproved(context, state, approved, [target], name)
      if (moved) return moved

      const markdown = context.serializeBlock(state.doc, target.index)
      const index = markdown.indexOf(search)
      if (index < 0) {
        const shown = showBlocks(context, state, [target], name)
        return fail(
          'no_match',
          formatResult(
            [
              `old_text does not occur in block ${target.ref}, and the document did not change. The block changed, or old_text is not an exact copy of its Markdown.`,
              'The current Markdown of the block follows. Copy old_text exactly from it, then call edit_block again.',
              ...shown.status,
            ],
            shown.body
          )
        )
      }
      const count = countMatches(markdown, search)
      if (count > 1)
        return fail(
          'ambiguous_match',
          `old_text occurs ${count} times in block ${target.ref}, and the document did not change. It must occur exactly once. Add more of the text before or after the change to old_text, so that it occurs only once. Then call edit_block again.`
        )

      // The edit works on the markdown of the block. Only a block that
      // reads back from its markdown as the same block can be changed in
      // part. Else the edit changes other parts of the block too.
      const { index: at } = target
      if (!readsBack(context, state, at, markdown)) {
        const shown = showBlocks(context, state, [target], 'replace_blocks')
        return fail(
          'parse_failed',
          formatResult(
            [
              `Block ${target.ref} cannot be changed in part, and the document did not change. Its Markdown does not keep all of its content, so an edit would also change other parts of the block.`,
              'The Markdown of the block follows. If the change is still necessary, write the full block with replace_blocks.',
              ...shown.status,
            ],
            shown.body
          )
        )
      }

      const edited =
        markdown.slice(0, index) +
        replacement +
        markdown.slice(index + search.length)
      const parsed = parseBlocks(
        context,
        name,
        'new_text',
        edited,
        state,
        at,
        at + 1
      )
      if (!parsed.ok) return parsed.result
      const fit = fitBlocks(state, name, at, at + 1, parsed.content)
      if (!fit.ok) return fit.result

      const tr = replaceBlocks(state, at, at + 1, fit.content)
      if (!tr)
        return unchangedResult(
          context,
          name,
          `Block ${target.ref} did not change: the new Markdown gives the same content as before.`
        )
      // The agent knows all of the new blocks only when it knew all of
      // the block before the edit.
      const read = context.reads.get(target.ref)
      const full = !!read?.full && read.rev === target.rev
      const place = {
        blocks,
        from: at,
        to: at + 1,
        content: fit.content,
      }
      return commitWrite(context, name, raw, tr, place, full, (result) => {
        const { state: next, written, removed } = result
        const status = [`Edited block ${target.ref}.`]
        if (fit.filled)
          status.push(
            `The Markdown of the block is now empty. A document needs at least one block, so the document now has one empty block: ${refList(written)}.`
          )
        else if (written.length === 0)
          status.push(
            `The Markdown of the block is now empty, so the block is deleted. ${invalidRefs(removed)}`
          )
        else if (written.length > 1 || written[0]!.ref !== target.ref)
          status.push(
            `The new Markdown makes ${countBlocks(written.length)}: ${refList(written)}.`
          )
        if (removed.length > 0 && written.length > 0)
          status.push(invalidRefs(removed))

        const stored = fit.filled
          ? { status: [], body: '' }
          : storedForm(context, next, written, edited)
        return formatResult([...status, ...stored.status], stored.body)
      })
    },
  }
}

/// The number of places where `search` occurs in `text`. Two places can
/// overlap.
function countMatches(text: string, search: string): number {
  let count = 0
  let from = text.indexOf(search)
  while (from >= 0) {
    count++
    from = text.indexOf(search, from + 1)
  }
  return count
}
