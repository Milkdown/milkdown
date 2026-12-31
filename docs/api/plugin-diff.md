# @milkdown/plugin-diff

Diff review plugin for [milkdown](https://milkdown.dev/). Compares two documents and lets users accept or reject individual changes.

## Usage

```typescript
import { diffComponent } from '@milkdown/kit/component/diff'
import { Editor } from '@milkdown/kit/core'
import { diff } from '@milkdown/kit/plugin/diff'
import { commonmark } from '@milkdown/kit/preset/commonmark'

const editor = await Editor.make()
  .use(commonmark)
  .use(diff)
  .use(diffComponent)
  .create()
```

### With Crepe

```typescript
import { Crepe, CrepeFeature } from '@milkdown/crepe'

const crepe = new Crepe({
  root: '#editor',
  features: {
    [CrepeFeature.AI]: true,
  },
})
await crepe.create()
```

## Starting a Diff Review

Pass the modified markdown to `startDiffReviewCmd`. The editor will show the differences and lock editing until the review is complete.

```typescript
import { startDiffReviewCmd } from '@milkdown/kit/plugin/diff'
import { callCommand } from '@milkdown/kit/utils'

editor.action(
  callCommand(startDiffReviewCmd.key, '# Updated content\n\nNew paragraph.')
)
```

You can also pass a pre-parsed ProseMirror `Node` directly using `startDiffReviewFromDocCmd`, which avoids the serialize→parse round-trip:

```typescript
import { startDiffReviewFromDocCmd } from '@milkdown/kit/plugin/diff'

editor.action(callCommand(startDiffReviewFromDocCmd.key, someDocNode))
```

A review does not show a difference in an attr of `ignoreAttrs`, or the delete of a trailing empty paragraph. Accept all without a reject puts the whole target in the document, so it also applies such a difference, but the accept of a chunk does not. To prevent this, start the review with the result of `computeAcceptedDoc`: the document after the user accepts each change that the review shows. Accept all then gives this document, and in most cases the accept of each chunk gives it too.

`computeAcceptedDoc` has known limits. When a change splits a list, joins lists, or crosses the boundary between two lists that differ only in the marker or the delimiter, the diff can pair the lists in another way after each accept. Then the accept of each chunk can give a list another marker than accept all. When an empty paragraph becomes the last block during the review, the review no longer shows its delete, so the accept of each chunk can leave it, and accept all deletes it.

```typescript
import { editorViewCtx } from '@milkdown/kit/core'
import {
  computeAcceptedDoc,
  diffConfig,
  startDiffReviewFromDocCmd,
} from '@milkdown/kit/plugin/diff'

editor.action((ctx) => {
  const { doc } = ctx.get(editorViewCtx).state
  const target = computeAcceptedDoc(doc, someDocNode, ctx.get(diffConfig.key))
  callCommand(startDiffReviewFromDocCmd.key, target)(ctx)
})
```

A change in the text of a block covers whole words. The browser finds the words with `Intl.Segmenter`, so this also works for languages with no spaces between words, such as Japanese. A replacement of one character, and a change that only adds or only deletes letters, stay as they are.

## Accepting and Rejecting Changes

Users can click the Accept/Reject buttons on each change in the UI. You can also control this programmatically:

```typescript
import {
  acceptAllDiffsCmd,
  clearDiffReviewCmd,
  acceptDiffChunkCmd,
  rejectDiffChunkCmd,
} from '@milkdown/kit/plugin/diff'
import { callCommand } from '@milkdown/kit/utils'

// Accept all remaining changes
editor.action(callCommand(acceptAllDiffsCmd.key))

// Clear the review (discard remaining changes, keep accepted ones)
editor.action(callCommand(clearDiffReviewCmd.key))

// Accept/reject a specific change by index
editor.action(callCommand(acceptDiffChunkCmd.key, 0))
editor.action(callCommand(rejectDiffChunkCmd.key, 0))
```

The diff automatically deactivates and unlocks the editor when all changes have been resolved.

In a read-only editor (`view.editable` is `false`), the Accept button of each change of the diff component is disabled and does nothing, because an accept changes the document. The Reject button stays enabled, because a reject does not change the document. When the editor is editable again, the Accept buttons are enabled again. The commands do not check `view.editable`: code that calls them can still change the document.

### Units of Changes

Some changes cannot apply on their own. A node that the schema allows only at some places, such as a frontmatter that must be the first child of the doc, can take the place of a paragraph. The diff then gives two changes: delete the paragraph, and insert the node after it. When the insert applies first, the node is at a place that the schema does not allow, and `tr.replace` changes it into another node.

So the plugin groups the changes into units. A review accepts or rejects a unit as one:

1. Pending changes that touch, with no unchanged content between them, make a run. When each change of the run can apply on its own, with no filler block, each change is a unit. Else the whole run is one unit.
2. A unit that cannot apply, with a filler block allowed, joins the unit before it or the unit after it. It does not join when the joined range would undo a reject. Then it stays as it is, and its accept returns `false`. When a node has more than 500 children, such as a doc with more than 500 top-level blocks, `computeDocDiff` does not match its children. It compares the tokens of its content with one ChangeSet. A block that gets another type can then have a change for its opening token and one for its closing token. These two then make one unit. With very many edits, the ChangeSet can give one change from the first difference to the last one, so the review has only one chunk.

A range can apply when `tr.replace` changes the doc and puts the content of the new doc in its place as it is, in the same types of parent nodes as in the new doc. A filler block is a block that `tr.replace` adds after the content, to fill a node that it leaves empty, such as an empty paragraph in a blockquote. The units differ from the changes only where the replace of a change on its own does not give the content of the new doc.

- `acceptDiffChunkCmd` and `rejectDiffChunkCmd` take the index of a change in `getPendingChanges`, and act on the whole unit of that change.
- `acceptDiffRangeCmd` grows the range to cover each unit of more than one change that it intersects. `rejectDiffRangeCmd` rejects the whole unit of each change that it rejects.
- A reject rejects the changes of the unit at that time, and no other change. A rejected change is not in a unit, so a later change of the doc does not join it to a pending change.
- Each accept command returns `false` and changes nothing when its replace would undo a reject, does not change the doc, or does not put its content in its place as it is. A replace undoes a reject when it removes content that a reject kept, or puts in content that a reject left out. Thus an accept never applies a rejected change, apart from the case of repeated content in the known limits below. An accept that returns `true` always changes the doc.
- `acceptAllDiffsCmd` with a rejected change applies, in one transaction, each unit that can apply, and skips the others. A skipped unit can apply after the units next to it did, so it tries again while it makes progress. When it skips no unit, the review ends. Else the review stays open with the changes that are left. It returns `false` when no unit can apply. While a review is open, undo cannot change the doc. After the review ends, the changes of one accept all are one undo step.

`getPendingUnits` gives the units of the pending changes. The plugin groups the pending changes after each change of the doc and after each reject, and keeps the units in `DiffState.units`. A user interface that shows a chunk for each unit, or for a group of whole units, matches the commands. `acceptableRange` tells if an accept of a range can apply, and which range it applies. The diff component of `@milkdown/kit/component/diff` uses both. Its chunks do not overlap, so an accept of one chunk does not apply a change of another chunk.

```typescript
import { diffPluginKey, getPendingUnits } from '@milkdown/kit/plugin/diff'

const diffState = diffPluginKey.getState(view.state)
if (diffState) {
  for (const unit of getPendingUnits(diffState)) {
    // unit.fromA..unit.toA in the current doc, unit.fromB..unit.toB in
    // the new doc, and unit.changes.
  }
}
```

### Rejected Deletions

A deletion has an empty range in the new doc. So the plugin tells a rejected deletion by its range of the current doc. `DiffState.rejectedRanges` keeps the range of the current doc of each reject, and the plugin maps it through each change of the doc. A deletion is rejected when its deleted range shares content with such a range. Thus a deletion of content that a reject kept stays rejected, also when a later diff puts it at another position of the new doc or splits it in two. `rejectDiffRangeCmd` rejects each deletion in its range of the current doc, also one at the edge of the range in the new doc. Two deletions that only touch do not share content, so a reject of one keeps the other pending. An empty range of the current doc, such as that of a rejected insert, keeps no content, so it rejects no deletion. A reject of the same range again adds nothing.

A change with content in the new doc is rejected when its range of the new doc overlaps a rejected range, and its range of the current doc is inside the range of the current doc of that reject. A rejected insert has an empty range of the current doc, and an accept next to it can move that point. So it rejects each insert that overlaps it in the new doc. Thus a rejected change stays rejected, apart from the case of repeated content below.

Known limits:

- A deletion that overlaps a rejected range is rejected as a whole, also the part outside the range.
- When a later diff joins a pending deletion to a rejected change, the joined change is larger, so it is another change and it stays pending. Its accept would undo the reject, so each accept command returns `false` for it. It can only be rejected.
- Content that a reject kept can also come back as new changes that replace it. For example, `1. nuq\n\n2. raq siq\n\n3. zeq boq` becomes `1. nuq\n2. zeq boq`. Reject the deletion of item 2, and accept the change of the list spread. The next diff then replaces `raq` with `zeq` and `siq` with `boq`. Their accepts would undo the reject, so they return `false`. The user must reject them.
- Repeated content: when the new doc has the same content more than once, the diff after an accept can match an accepted copy to the place of a rejected copy, and show the rejected copy as a new change. For example, the new doc adds the same block twice. Reject the first one, accept the other one, then accept all: the doc can get the rejected copy.
- Accept all can leave a filler block, such as an empty paragraph, when its last replace needs one.

### Collaborative review

A review locks the local edits of the document. It lets a remote change through: a transaction whose `transactionOriginMeta` is `remoteOrigin`. `@milkdown/plugin-collab` sets this origin, so a collaborative review needs no configuration. Set `onReviewInvalidated` to know when a remote change ends a review:

```typescript
import { diffConfig } from '@milkdown/kit/plugin/diff'

editor.config((ctx) => {
  ctx.update(diffConfig.key, (config) => ({
    ...config,
    onReviewInvalidated: (reason) => console.warn('Review interrupted', reason),
  }))
})
```

For a binding that does not set the origin, set the origin on its transactions, or set `diffConfig.isRemoteTransaction`. Do not reject remote changes. A remote change is already in the shared document, so the next update of the editor would write the old content back, and the change would be lost for all peers.

The peers do not see the review. They see only the changes that the user accepts.

The review can continue when the incoming edits are in blocks entirely before or entirely after the proposed changes. When one update edits both sides, the review can continue if the complete original review blocks are unchanged and occur exactly once in both documents. If all the original blocks are empty, including containers with only empty blocks, the review ends with `conflict`. Leaf nodes can still identify a block by their type or attributes. A pure insert between blocks has no original block to identify, so it also ends with `conflict` when one update edits both sides. Each incoming content change can trigger a full document diff. Overlapping or ambiguous edits end the review with `conflict`. An edit after a rejection ends it with `rejected-changes` to avoid restoring rejected suggestions.

Units returned by `getPendingUnits` capture `diffState.version`. Include that version in custom accept or reject ranges so stale commands return `false`. The version changes when the document changes, for example after an accept or a sync. A reject does not change the document, so units that you read before a reject stay valid. After an accept, read the units again. A range without a version is not checked. Make sure that its positions are current.

The version does not make an index safe. An index names a place in the list of `getPendingChanges`, and a reject removes an item from that list without a change of the version. So, after a reject, a kept index can name a different change. For a delayed accept or reject of one change, such as after a confirmation dialog, keep the unit from `getPendingUnits` and pass it to `acceptDiffRangeCmd` or `rejectDiffRangeCmd`. For a delayed bulk command, check the version before dispatch.

During a review, undo and redo do nothing. The plugin puts a lock on the history in `editorHistoryCtx` of `@milkdown/kit/core`. The undo keys, `undoCommand` and `redoCommand`, the code blocks and the panels of Crepe all use this history. Use it for your own undo buttons too. A direct call of the `undo` of `y-prosemirror` has no lock: it changes the shared document first. The review rejects this change, but the next remote change can bring it into the editor. The same rules above decide whether the review continues.

Each accept is one undo step.

Keep snapshot previews and live reviews mutually exclusive. A historical snapshot that y-prosemirror renders also has the remote origin. Disable snapshot rendering during review and return to the live document before starting a review.

## Plugin Configuration

```typescript
import { diffConfig } from '@milkdown/kit/plugin/diff'

Editor.make()
  .config((ctx) => {
    ctx.update(diffConfig.key, (prev) => ({
      ...prev,
      // Ignore these attrs when diffing. This is the default: the marker of a
      // list.
      ignoreAttrs: {
        bullet_list: ['marker'],
        ordered_list: ['delimiter'],
      },
    }))
  })
  .use(diff)
  .use(diffComponent)
  .create()
```

## Component Configuration

The diff component handles the visual rendering of changes. It can be configured through `diffComponentConfig`:

```typescript
import { diffComponentConfig } from '@milkdown/kit/component/diff'

Editor.make()
  .config((ctx) => {
    ctx.update(diffComponentConfig.key, (prev) => ({
      ...prev,
      acceptLabel: 'Apply', // Accept button text (default: 'Accept')
      rejectLabel: 'Discard', // Reject button text (default: 'Reject')
      customBlockTypes: [
        // Node types using custom node views
        'table',
        'image-block',
        'code_block',
      ],
    }))
  })
  .use(diff)
  .use(diffComponent)
  .create()
```

### Custom Block Types

ProseMirror's inline decorations cannot penetrate custom node views. The `customBlockTypes` option tells the diff component which node types need block-level replacement handling instead of inline decorations.

When using Crepe, this is pre-configured with `['table', 'image-block', 'code_block']`.

## Styling

The diff component uses CSS classes that you need to style. When using Crepe, styles are included in the theme CSS automatically.

For standalone usage, the main CSS classes are:

| Class                           | Description                                                                              |
| ------------------------------- | ---------------------------------------------------------------------------------------- |
| `.milkdown-diff-removed`        | Inline deletion (strikethrough)                                                          |
| `.milkdown-diff-removed-block`  | Block-level deletion (node overlay)                                                      |
| `.milkdown-diff-added`          | Inline insertion                                                                         |
| `.milkdown-diff-added-block`    | Block-level insertion widget                                                             |
| `.milkdown-diff-controls`       | Inline Accept/Reject button container                                                    |
| `.milkdown-diff-controls-block` | Block-level Accept/Reject button container                                               |
| `.milkdown-diff-accept`         | Accept button. It is `:disabled` when an accept cannot apply, and in a read-only editor. |
| `.milkdown-diff-reject`         | Reject button                                                                            |

## Plugin

@diff
@diffPlugin
@diffPluginKey
@diffConfig

## Commands

@startDiffReviewCmd
@startDiffReviewFromDocCmd
@acceptDiffChunkCmd
@rejectDiffChunkCmd
@acceptDiffRangeCmd
@rejectDiffRangeCmd
@acceptAllDiffsCmd
@clearDiffReviewCmd

## Utilities

@computeDocDiff
@getPendingChanges
@getPendingUnits
@acceptableRange
@computeAcceptedDoc
@isPlaceholderBlock
@isChangeRejected

## Types

@DiffState
@DiffConfig
@DiffRange
@DiffUnit
@RejectedRange
@DiffAction
@ComputeDocDiffOptions
@ComputeDiffRange
@DiffIgnoreAttrs
