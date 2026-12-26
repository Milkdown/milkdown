import type { ToolFactory } from './context'

import { getOutline } from './get-outline'
import { getSelection } from './get-selection'
import { readDocument } from './read-document'
import { searchDocument } from './search-document'

/// The tools that read the document, in the order that a session lists
/// them.
export const readTools: readonly ToolFactory[] = Object.freeze([
  getOutline,
  readDocument,
  searchDocument,
  getSelection,
])
