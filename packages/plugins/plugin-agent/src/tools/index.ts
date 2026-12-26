import type { ToolFactory } from './context'

import { deleteBlocks } from './delete-blocks'
import { editBlock } from './edit-block'
import { getOutline } from './get-outline'
import { getSelection } from './get-selection'
import { insertBlocks } from './insert-blocks'
import { readDocument } from './read-document'
import { replaceBlocks } from './replace-blocks'
import { searchDocument } from './search-document'

/// The tools that read the document, in the order that a session lists
/// them.
export const readTools: readonly ToolFactory[] = Object.freeze([
  getOutline,
  readDocument,
  searchDocument,
  getSelection,
])

/// The tools that change the document, in the order that a session
/// lists them.
export const writeTools: readonly ToolFactory[] = Object.freeze([
  editBlock,
  replaceBlocks,
  insertBlocks,
  deleteBlocks,
])
