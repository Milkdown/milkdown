/// @internal
/// The owners that are active, the last one is the current one. An owner
/// is active only for the time of a synchronous call, and the calls can
/// nest.
export class OwnerScope {
  #owners: object[] = []

  /// The current owner, if there is one.
  get current(): object | undefined {
    return this.#owners[this.#owners.length - 1]
  }

  /// Call `fn` with `owner` as the current owner.
  run = <T>(owner: object, fn: () => T): T => {
    this.#owners.push(owner)
    try {
      return fn()
    } finally {
      this.#owners.pop()
    }
  }
}
