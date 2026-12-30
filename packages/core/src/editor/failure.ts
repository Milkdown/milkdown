import type { MilkdownPlugin } from '@milkdown/ctx'

import { ErrorCode, MilkdownError } from '@milkdown/exception'

/// @internal
/// Where a slice or a timer comes from: a plugin, or a config of the
/// editor. It is `undefined` when the editor does not know: the slice or
/// the timer was not added in the setup of a plugin. It is `null` when
/// the slice or the timer is not there.
export type Origin = MilkdownPlugin | 'config' | undefined | null

/// What the plugin did, for each error that the editor explains.
const actions: Partial<Record<string, string>> = {
  [ErrorCode.timerTimeout]: 'Waited by',
  [ErrorCode.timerNotFound]: 'Asked by',
  [ErrorCode.contextNotFound]: 'Asked by',
  [ErrorCode.sliceNotReady]: 'Asked by',
  [ErrorCode.sliceAlreadyInjected]: 'Injected again by',
  [ErrorCode.registryClosed]: 'Changed by',
}

const nameOf = (origin: MilkdownPlugin | 'config') => {
  if (origin === 'config') return 'a config of the editor'

  const { meta } = origin
  if (!meta) return 'a plugin without metadata'

  return meta.package
    ? `${meta.displayName} (${meta.package})`
    : meta.displayName
}

const originLine = (label: string, origin: Origin) => {
  if (origin === null) return []
  if (origin === undefined)
    return [`${label}: unknown. It was not added in the setup of a plugin.`]

  return [`${label}: ${nameOf(origin)}`]
}

/// @internal
/// Add the plugins to an error that a plugin of the editor failed with:
/// the plugins that failed, and the plugin that the slice or the timer of
/// the error comes from. The error that is given is the `cause` of the
/// new one.
///
/// Only the errors of ctx and of core are explained. Another error is
/// given back as it is, so that the code that waits for it still gets its
/// own error.
export function explainFailure(
  reason: unknown,
  plugins: readonly MilkdownPlugin[],
  origin: (kind: 'slice' | 'timer', name: string) => Origin
): unknown {
  if (!(reason instanceof MilkdownError)) return reason

  // The code of an error of a plugin can be a name of `Object.prototype`.
  if (!Object.hasOwn(actions, reason.code)) return reason
  const action = actions[reason.code]
  if (!action) return reason

  const lines: string[] = []
  const names = [...new Set(plugins.map(nameOf))]
  if (names.length > 0) lines.push(`${action}: ${names.join(', ')}`)

  const { subject } = reason
  if (subject !== undefined && reason.code === ErrorCode.timerTimeout)
    lines.push(...originLine('Recorded by', origin('timer', subject)))
  if (subject !== undefined && reason.code === ErrorCode.sliceAlreadyInjected)
    lines.push(...originLine('Injected first by', origin('slice', subject)))

  if (lines.length === 0) return reason

  return new MilkdownError(
    reason.code,
    [reason.message, ...lines.map((line) => `  ${line}`)].join('\n'),
    { cause: reason, subject }
  )
}
