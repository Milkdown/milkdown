import type { MilkdownPlugin } from '@milkdown/ctx'

import { strikethroughAttr, strikethroughSchema } from '../mark'
import {
  extendListItemSchemaForTask,
  footnoteDefinitionSchema,
  footnoteReferenceSchema,
  tableCellSchema,
  tableHeaderRowSchema,
  tableHeaderSchema,
  tableRowSchema,
  tableSchema,
} from '../node'

/// The nodes and the marks of the preset, with their attributes. They
/// extend the ones of the commonmark preset.
export const schema: MilkdownPlugin[] = [
  extendListItemSchemaForTask,

  tableSchema,
  tableHeaderRowSchema,
  tableRowSchema,
  tableHeaderSchema,
  tableCellSchema,

  footnoteDefinitionSchema,
  footnoteReferenceSchema,

  strikethroughAttr,
  strikethroughSchema,
].flat()
