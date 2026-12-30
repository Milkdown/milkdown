import { MilkdownError } from '@milkdown/exception'

// The codes of the errors of this plugin. Each is the `code` of a
// `MilkdownError`.

export function ctxNotBind() {
  return new MilkdownError(
    'ctxNotBind',
    'Context not bind, please make sure the plugin has been initialized.'
  )
}

export function missingYjsDoc() {
  return new MilkdownError(
    'missingYjsDoc',
    'Missing yjs doc, please make sure you have bind one.'
  )
}

export function collabSchemaMismatch(names: readonly string[]) {
  return new MilkdownError(
    'collabSchemaMismatch',
    `The shared document has nodes or marks that the schema of the editor does not have: ${names.join(', ')}. Use the same plugins in each editor of the document.`
  )
}
