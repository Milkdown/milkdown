import type { Ctx, SliceType } from '@milkdown/ctx'

/// @internal
/// Whether `next` is `prev` with some items taken out and nothing else
/// changed. The cleanup of a plugin takes its own items out of a
/// registry, and that is not a late change.
export function isRemovalOnly<T>(
  prev: readonly T[],
  next: readonly T[]
): boolean {
  let index = 0
  for (const item of next) {
    while (index < prev.length && prev[index] !== item) index += 1
    if (index === prev.length) return false
    index += 1
  }
  return true
}

/// @internal
/// Close a registry. The step that uses the registry calls it at the
/// time it reads the registry. From then on, `onLate` is called for each
/// change that adds an item or changes the order. It can throw: the
/// error then goes to the code that made the change.
///
/// It gives back a function that opens the registry again.
export function closeRegistry<T>(
  ctx: Ctx,
  registry: SliceType<T[]>,
  onLate: (name: string) => void
): () => void {
  const slice = ctx.use(registry)
  // A copy: an updater can change the list of the registry in place.
  let accepted: readonly T[] = [...slice.get()]
  return slice.on((next) => {
    try {
      if (!isRemovalOnly(accepted, next)) onLate(registry.name)
    } finally {
      // Also when `onLate` throws. The change is in the registry, and a
      // plugin that takes its own item out later must not get an error
      // for the change of another plugin.
      accepted = [...next]
    }
  })
}

/// @internal
/// Make a function that runs `work` one time in the next microtask, also
/// when it is called more than one time before that. `work` does not run
/// when `skip` is true at that time. An error of `work` is logged: there
/// is no caller to give it to.
export function batch(work: () => void, skip: () => boolean): () => void {
  let scheduled = false
  return () => {
    if (scheduled) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      if (skip()) return
      try {
        work()
      } catch (error) {
        console.error(error)
      }
    })
  }
}
