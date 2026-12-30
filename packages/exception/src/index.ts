import { ErrorCode } from './code'
import { MilkdownError } from './error'

export { ErrorCode } from './code'
export { MilkdownError } from './error'

const functionReplacer = (_: string, value: unknown) =>
  typeof value === 'function' ? '[Function]' : value

const stringify = (x: unknown): string => JSON.stringify(x, functionReplacer)

export function docTypeError(type: unknown) {
  return new MilkdownError(
    ErrorCode.docTypeError,
    `Doc type error, unsupported type: ${stringify(type)}`
  )
}

export function contextNotFound(name: string) {
  return new MilkdownError(
    ErrorCode.contextNotFound,
    `Context "${name}" not found, do you forget to inject it?`,
    { subject: name }
  )
}

export function sliceNotReady(name: string, timer?: string) {
  const hint = timer
    ? `Wait for the timer "${timer}".`
    : 'The plugin that gives the value did not run yet.'
  return new MilkdownError(
    ErrorCode.sliceNotReady,
    `Slice "${name}" has no value yet. ${hint}`,
    { subject: name }
  )
}

export function sliceAlreadyInjected(name: string) {
  return new MilkdownError(
    ErrorCode.sliceAlreadyInjected,
    `Slice "${name}" is already in the ctx. Remove it before you inject it again.`,
    { subject: name }
  )
}

export function registryClosed(name: string, made: string, timers: string) {
  return new MilkdownError(
    ErrorCode.registryClosed,
    `Cannot add to "${name}" or change its order: the ${made} is already made. Make the change earlier. A plugin that needs more time can add its own timer to "${timers}".`,
    { subject: name }
  )
}

export function timerNotFound(name: string) {
  return new MilkdownError(
    ErrorCode.timerNotFound,
    `Timer "${name}" not found, do you forget to record it?`,
    { subject: name }
  )
}

export function timerTimeout(name: string, timeout: number) {
  return new MilkdownError(
    ErrorCode.timerTimeout,
    `Timer "${name}" was not done in ${timeout}ms.`,
    { subject: name }
  )
}

export function ctxCallOutOfScope() {
  return new MilkdownError(
    ErrorCode.ctxCallOutOfScope,
    'Should not call a context out of the plugin.'
  )
}

export function createNodeInParserFail(
  nodeType: object,
  attrs?: unknown,
  content?: unknown[]
) {
  const nodeTypeName = 'name' in nodeType ? nodeType.name : nodeType
  const heading = `Cannot create node for ${nodeTypeName}`
  const serialize = (x: unknown): string => {
    if (x == null) return 'null'

    if (Array.isArray(x)) {
      return `[${x.map(serialize).join(', ')}]`
    }

    if (typeof x === 'object') {
      if ('toJSON' in x && typeof (x as any).toJSON === 'function') {
        return JSON.stringify((x as any).toJSON())
      }

      if ('spec' in x) {
        return JSON.stringify((x as any).spec)
      }

      return JSON.stringify(x)
    }

    if (
      typeof x === 'string' ||
      typeof x === 'number' ||
      typeof x === 'boolean'
    ) {
      return JSON.stringify(x)
    }

    if (typeof x === 'function') {
      return `[Function: ${(x as Function).name || 'anonymous'}]`
    }

    try {
      return String(x)
    } catch {
      return '[Unserializable]'
    }
  }

  const headingMessage = ['[Description]', heading] as const
  const attrsMessage = ['[Attributes]', attrs] as const
  const contentMessage = [
    '[Content]',
    (content ?? []).map((node) => {
      if (!node) return 'null'

      if (typeof node === 'object' && 'type' in node) {
        return `${node}`
      }

      return serialize(node)
    }),
  ] as const

  const messages = [headingMessage, attrsMessage, contentMessage].reduce(
    (acc, [title, value]) => {
      const message = `${title}: ${serialize(value)}.`
      return acc.concat(message)
    },
    [] as string[]
  )

  return new MilkdownError(
    ErrorCode.createNodeInParserFail,
    messages.join('\n')
  )
}

export function stackOverFlow() {
  return new MilkdownError(
    ErrorCode.stackOverFlow,
    'Stack over flow, cannot pop on an empty stack.'
  )
}

export function parserMatchError(node: unknown) {
  return new MilkdownError(
    ErrorCode.parserMatchError,
    `Cannot match target parser for node: ${stringify(node)}.`
  )
}

export function serializerMatchError(node: unknown) {
  return new MilkdownError(
    ErrorCode.serializerMatchError,
    `Cannot match target serializer for node: ${stringify(node)}.`
  )
}

export function getAtomFromSchemaFail(type: 'mark' | 'node', name: string) {
  return new MilkdownError(
    ErrorCode.getAtomFromSchemaFail,
    `Cannot get ${type}: ${name} from schema.`
  )
}

export function expectDomTypeError(node: unknown) {
  return new MilkdownError(
    ErrorCode.expectDomTypeError,
    `Expect to be a dom, but get: ${stringify(node)}.`
  )
}

export function callCommandBeforeEditorView() {
  return new MilkdownError(
    ErrorCode.callCommandBeforeEditorView,
    "You're trying to call a command before editor view initialized, make sure to get commandManager from ctx after editor view has been initialized"
  )
}

export function missingRootElement() {
  return new MilkdownError(
    ErrorCode.missingRootElement,
    'Missing root element, milkdown cannot find root element of the editor.'
  )
}

export function missingNodeInSchema(name: string) {
  return new MilkdownError(
    ErrorCode.missingNodeInSchema,
    `Missing node in schema, milkdown cannot find "${name}" in schema.`
  )
}

export function missingMarkInSchema(name: string) {
  return new MilkdownError(
    ErrorCode.missingMarkInSchema,
    `Missing mark in schema, milkdown cannot find "${name}" in schema.`
  )
}

export function lifecycleWaitTimeout(
  waiting: 'create' | 'destroy' | 'remove',
  waitsFor: 'create' | 'destroy',
  timeout: number
) {
  const outcome =
    waiting === 'create'
      ? 'The editor is not created.'
      : `The ${waiting} still runs when the create ends.`
  return new MilkdownError(
    ErrorCode.lifecycleWaitTimeout,
    `The ${waiting} of the editor waited ${timeout}ms for a ${waitsFor} that did not end. ${outcome} A plugin that awaits the create, the destroy or the remove of its own editor while it loads or cleans up waits for itself.`
  )
}
