/// What a ctx tells its observer about:
///
/// - `inject` and `remove`: a slice is added to the ctx or removed from it.
/// - `use`: a slice is read or written.
/// - `record` and `clear`: a timer is added to the ctx or removed from it.
/// - `done`: a timer is done.
/// - `wait`: a wait for a timer starts.
/// - `waited` and `timeout`: that wait ends, because the timer is done or
///   because it was not done in time.
export type CtxEventType =
  | 'inject'
  | 'remove'
  | 'use'
  | 'record'
  | 'clear'
  | 'done'
  | 'wait'
  | 'waited'
  | 'timeout'

/// A function that a ctx calls for each thing that is done with it. The
/// name is the name of the slice or of the timer.
export type CtxObserver = (type: CtxEventType, name: string) => void
