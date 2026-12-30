/// The codes of the errors of `@milkdown/ctx`, `@milkdown/transformer`,
/// `@milkdown/core` and `@milkdown/utils`. A plugin has the codes of its
/// own errors: the code of a `MilkdownError` is a string.
export enum ErrorCode {
  docTypeError = 'docTypeError',
  contextNotFound = 'contextNotFound',
  sliceNotReady = 'sliceNotReady',
  sliceAlreadyInjected = 'sliceAlreadyInjected',
  registryClosed = 'registryClosed',
  timerNotFound = 'timerNotFound',
  timerTimeout = 'timerTimeout',
  ctxCallOutOfScope = 'ctxCallOutOfScope',
  createNodeInParserFail = 'createNodeInParserFail',
  stackOverFlow = 'stackOverFlow',
  parserMatchError = 'parserMatchError',
  serializerMatchError = 'serializerMatchError',
  getAtomFromSchemaFail = 'getAtomFromSchemaFail',
  expectDomTypeError = 'expectDomTypeError',
  callCommandBeforeEditorView = 'callCommandBeforeEditorView',
  missingRootElement = 'missingRootElement',
  missingNodeInSchema = 'missingNodeInSchema',
  missingMarkInSchema = 'missingMarkInSchema',
  lifecycleWaitTimeout = 'lifecycleWaitTimeout',
}
