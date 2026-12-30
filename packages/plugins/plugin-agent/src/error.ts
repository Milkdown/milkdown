import { MilkdownError } from '@milkdown/exception'

// The code of the error of this plugin. It is the `code` of a
// `MilkdownError`.

export function agentSessionActive() {
  return new MilkdownError(
    'agentSessionActive',
    'An agent session is already active for this editor. Call dispose() on the active session before you create a new one.'
  )
}
