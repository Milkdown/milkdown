import { ctxCallOutOfScope } from '@milkdown/exception'

/// @internal
/// The value of a slice of a function before its plugin ran. This file is
/// not in the exports of the service directory.
export const outOfScope = (() => {
  throw ctxCallOutOfScope()
}) as (...args: any[]) => never
