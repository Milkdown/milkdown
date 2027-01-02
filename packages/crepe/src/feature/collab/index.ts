import type { MilkdownPlugin } from '@milkdown/kit/ctx'
import type { CollabServiceOptions } from '@milkdown/kit/plugin/collab'
import type { Awareness } from 'y-protocols/awareness'
import type { XmlFragment } from 'yjs'

import {
  collab as collabPlugin,
  CollabReady,
  collabServiceCtx,
} from '@milkdown/kit/plugin/collab'
import { yjsRangeCodec } from '@milkdown/kit/plugin/collab-comment'
import { commentConfig } from '@milkdown/kit/plugin/comment'

import type { DefineFeature } from '../shared'
import type { CollabUser } from './user'

import { withMeta } from '../../utils'
import { collabActivityPlugin } from './activity'
import { buildCursor, buildSelection } from './cursor'

export type { CollabUser } from './user'

/// The configuration of the collab feature.
export interface CollabFeatureConfig {
  /// The fragment of the shared document that holds the content, for
  /// example `doc.getXmlFragment('prosemirror')`.
  fragment: XmlFragment

  /// The awareness of the shared document, for example
  /// `provider.awareness`. Without it, the editor does not show the cursors
  /// of the peers.
  awareness?: Awareness

  /// The user of this editor. The feature writes it to the `user` field of
  /// the awareness. Do not give it when your app writes the field itself.
  /// When you later give another awareness to the collab service, write the
  /// field of that one yourself.
  user?: CollabUser

  /// Options of the collab service, for example the undo options of
  /// `y-prosemirror`. By default the feature sets the cursor and the
  /// selection builder of `yCursorOpts`.
  options?: CollabServiceOptions
}

const connect = (config: CollabFeatureConfig): MilkdownPlugin => {
  const plugin: MilkdownPlugin = (ctx) => async () => {
    await ctx.wait(CollabReady)
    const { fragment, awareness, user, options } = config

    const service = ctx.get(collabServiceCtx)
    service.bindXmlFragment(fragment).setOptions({
      ...options,
      yCursorOpts: {
        cursorBuilder: buildCursor,
        selectionBuilder: buildSelection,
        ...options?.yCursorOpts,
      },
    })
    if (awareness) service.setAwareness(awareness)
    service.connect()
    if (awareness && user) awareness.setLocalStateField('user', user)
  }
  return withMeta(plugin, { displayName: 'CollabConnect', group: 'Collab' })
}

/// Collaborative editing with Yjs. It is not one of the flags of
/// `CrepeFeature`, because it needs the packages `yjs`, `y-prosemirror` and
/// `y-protocols`. Add it with `addFeature`, before `create`:
///
/// ```ts
/// import { collab } from '@milkdown/crepe/feature/collab'
/// import '@milkdown/crepe/theme/common/collab.css'
///
/// crepe.addFeature(collab, {
///   fragment: doc.getXmlFragment('prosemirror'),
///   awareness: provider.awareness,
///   user: { name: 'Mirone', color: '#5e81ac' },
/// })
/// ```
///
/// The editor connects in `create`. The content of the shared document then
/// takes the place of `defaultValue`. `create` rejects when the shared
/// document has content that the features of the editor do not know.
///
/// The host owns the document and the provider: the feature does not make
/// or destroy them, and does not wait for a sync.
export const collab: DefineFeature<CollabFeatureConfig> = (editor, config) => {
  if (!config?.fragment)
    throw new Error('The collab feature needs a fragment in its config.')
  editor
    // With the comment feature, the range of each thread is written as
    // relative positions of Yjs, so that each peer has the same range.
    // Only an active comment feature injects the slice. A codec of the
    // host stays.
    .config((ctx) => {
      if (!ctx.isInjected(commentConfig.key)) return
      ctx.update(commentConfig.key, (prev) =>
        prev.rangeCodec ? prev : { ...prev, rangeCodec: yjsRangeCodec() }
      )
    })
    .use(collabPlugin)
    .use(connect(config))
    .use(collabActivityPlugin)
}
