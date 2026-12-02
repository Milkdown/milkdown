import { onTestFinished } from 'vitest'

import { Crepe, type CrepeConfig } from '../core'

/// Make a crepe editor for the test that is running, and destroy it when
/// that test is over.
///
/// An editor that is left alone keeps its timers, such as the throttled
/// update of a tooltip. One of them can fire after the test file is done
/// and its DOM is gone, and then the whole run fails with
/// `document is not defined`.
export function createCrepe(config?: CrepeConfig): Crepe {
  const crepe = new Crepe(config)
  onTestFinished(async () => {
    await crepe.destroy()
  })
  return crepe
}
