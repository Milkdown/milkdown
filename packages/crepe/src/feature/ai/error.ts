import { MilkdownError } from '@milkdown/kit/exception'

// The codes of the errors of the AI feature. Each is the `code` of a
// `MilkdownError`.

const functionReplacer = (_: string, value: unknown) =>
  typeof value === 'function' ? '[Function]' : value

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, functionReplacer)
  } catch {
    return '[Unserializable]'
  }
}

export function aiProviderError(cause: unknown) {
  const message = cause instanceof Error ? cause.message : safeStringify(cause)
  return new MilkdownError('aiProviderError', `AI provider error: ${message}`, {
    cause,
  })
}

export function aiBuildContextError(cause: unknown) {
  const message = cause instanceof Error ? cause.message : safeStringify(cause)
  return new MilkdownError(
    'aiBuildContextError',
    `AI buildContext failed: ${message}`,
    { cause }
  )
}
