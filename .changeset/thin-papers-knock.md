---
'@milkdown/components': major
'@milkdown/core': major
'@milkdown/crepe': major
'@milkdown/ctx': major
'@milkdown/exception': major
'@milkdown/kit': major
'@milkdown/plugin-agent': major
'@milkdown/plugin-automd': major
'@milkdown/plugin-block': major
'@milkdown/plugin-clipboard': major
'@milkdown/plugin-collab': major
'@milkdown/plugin-cursor': major
'@milkdown/plugin-diff': major
'@milkdown/plugin-emoji': major
'@milkdown/plugin-frontmatter': major
'@milkdown/plugin-highlight': major
'@milkdown/plugin-history': major
'@milkdown/plugin-indent': major
'@milkdown/plugin-listener': major
'@milkdown/plugin-mdx': major
'@milkdown/plugin-slash': major
'@milkdown/plugin-streaming': major
'@milkdown/plugin-tooltip': major
'@milkdown/plugin-trailing': major
'@milkdown/plugin-upload': major
'@milkdown/preset-commonmark': major
'@milkdown/preset-gfm': major
'@milkdown/prose': major
'@milkdown/react': major
'@milkdown/theme-nord': major
'@milkdown/transformer': major
'@milkdown/utils': major
'@milkdown/vue': major
---

Milkdown major version release.

## Breaking Changes

- feat(plugin-emoji)!: use the shortcode names of GitHub (#2871)
- feat(plugin-cursor)!: remove the dropCursorConfig alias (#2870)
- feat(core)!: give the inspection of an editor one structure with events (#2864)
- feat(core)!: name the plugins in the error of a create that fails (#2863)
- feat(ctx)!: give each plugin a kind and a target in its metadata (#2861)
- feat(core)!: close each registry when the step that uses it reads it (#2858)
- feat(core)!: give the ProseMirror state of the editor one owner (#2857)
- feat(core)!: remove the slices and the timers that a plugin leaves behind (#2855)
- feat(ctx)!: add slices that have no default value (#2854)
- refactor(exception)!: keep the errors of a plugin in the plugin (#2852)
- refactor(core)!: export each item by name, in five classes (#2851)
- feat(preset-gfm)!: store the alignment of a table column in the header cell only (#2846)
- feat(plugin-emoji)!: store emoji as text (#2847)
- feat(crepe)!: remove the CommonJS output (#2849)
- feat(plugin-prism)!: remove the package (#2845)
- feat(preset-commonmark)!: keep the label of a list item out of the document (#2848)
- feat(utils)!: remove the per-editor properties of composables (#2843)
- feat(kit)!: export plugin-collab from @milkdown/kit/plugin/collab (#2834)
- feat(plugin-collab)!: take the place of the undo history while connected (#2833)
- feat!: add a contract for the undo history of the editor (#2832)
- feat(plugin-listener)!: report changes that name their origin (#2831)
- feat(plugin-collab)!: convert shared documents to markdown and check the schema (#2830)
- feat(plugin-streaming)!: add a review mode that does not change the document (#2829)
- feat(plugin-streaming)!: keep remote changes while a stream runs (#2828)
- feat(preset-commonmark)!: keep the id of a heading out of the document (#2827)

## Feat

- feat(crepe): suggest emoji after a colon (#2874)
- feat(crepe): add the emoji feature (#2873)
- feat(kit): export the emoji plugin (#2872)
- feat(core): add editor.describe to tell what an editor has (#2865)
- feat(utils): give each plugin a target, and add withMeta (#2862)
- feat(core): do not count the time of a config for the timeouts (#2856)
- feat(crepe): add a collab feature (#2835)
- feat: do not normalize the document after a remote change (#2826)
- feat(plugin-diff): let remote changes through the review lock by default (#2824)
- feat(plugin-collab): name the origin of transactions that come from Yjs (#2823)

## Fix

- fix(components): give list items the listitem role (#2879)
- fix(scripts): put breaking commits in their own group of the changelog (#2878)
- fix(collab): respect host undo shortcut priority (#2869)
- fix(plugin-diff): preserve reviews across remote edits on both sides (#2868)
- fix(core): drop a transaction that comes after the view is destroyed (#2850)
- fix(plugin-diff): return false from a diff command that a plugin blocks (#2844)
- fix(plugin-automd): find a half-typed strong mark around an emphasis (#2841)
- fix(plugin-diff): review whole words (#2839)
- fix(components): keep the caret that a key moves right after a click in a table cell (#2840)
- fix(plugin-collab): do not dispatch to a destroyed editor (#2825)

## Chore

- chore: bump up oxfmt version to ^0.85.0 (#2877)
- chore: check the package layers in the lint and write the rules down (#2859)

## Refactor

- refactor(transformer): take the markdown algorithms from core (#2853)

## Test

- test(e2e): add a page with two Crepe editors that share a document (#2836)
