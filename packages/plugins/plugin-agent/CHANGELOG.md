# @milkdown/plugin-agent

## 8.0.0

### Major Changes

- bc19a23: Milkdown major version release.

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

### Patch Changes

- Updated dependencies [bc19a23]
  - @milkdown/core@8.0.0
  - @milkdown/ctx@8.0.0
  - @milkdown/exception@8.0.0
  - @milkdown/plugin-diff@8.0.0
  - @milkdown/prose@8.0.0
  - @milkdown/utils@8.0.0

## 7.28.1

### Patch Changes

- 8089896: Milkdown patch version release.

  ## Fix
  - fix(preset-gfm): add the missing cells of a short table row (#2816)
  - fix(plugin-automd): keep a half-typed strong mark until the next character (#2815)

- Updated dependencies [8089896]
  - @milkdown/core@7.28.1
  - @milkdown/ctx@7.28.1
  - @milkdown/exception@7.28.1
  - @milkdown/plugin-diff@7.28.1
  - @milkdown/prose@7.28.1
  - @milkdown/utils@7.28.1

## 7.28.0

### Minor Changes

- 1613ba2: Milkdown minor version release.

  ## Feat
  - feat(crepe): let the CodeMirror theme follow the theme of the editor (#2812)
  - feat(crepe): add the theme option and setTheme (#2811)
  - feat(crepe): select the theme with the data-crepe-theme attribute (#2810)
  - feat(crepe): highlight mermaid code with the language service (#2807)
  - feat(crepe): add the mermaid feature (#2806)
  - feat(plugin-agent): let a host refuse a write with a reason (#2778)
  - feat(plugin-agent): refuse a write in a read-only editor (#2766)
  - feat(crepe): support an agent session in the AI feature (#2762)
  - feat(plugin-agent): add the review mode (#2761)
  - feat(plugin-agent): add the format helpers, custom tools and the docs (#2756)
  - feat(plugin-agent): add the tools that change the document (#2755)
  - feat(plugin-agent): add the session and the tools that read the document (#2754)
  - feat(plugin-agent): add the package with the table of block references (#2753)
  - feat(plugin-streaming): add an optional session id (#2783)

  ## Fix
  - fix(components): drop the old language support of a code block (#2809)
  - fix(components): keep the newest async preview of a code block (#2805)
  - fix(crepe): read the markdown between two prices (#2794)
  - fix(crepe): escape the pipes of inline math in a table cell (#2793)
  - fix(preset-gfm): follow the GFM delimiter rules in the strikethrough input rule (#2804)
  - fix(plugin-streaming): replace a block in a blockquote or a list item (#2801)
  - fix(preset-gfm): do not add a row before the header row (#2800)
  - fix(plugin-automd): keep the text typed after a link out of the link (#2802)
  - fix(preset-commonmark): keep the nodes inside an inline code mark (#2780)
  - fix(plugin-upload): remove the placeholder when the upload fails (#2786)
  - fix(preset-commonmark): only split on trailing hardbreak at block end (#2785)
  - fix(preset-commonmark): update the whole link in updateLinkCommand (#2784)
  - fix(components): preserve pointer selection after a list item mounts (#2781)
  - fix(crepe): do not run the AI flow in a read-only editor (#2767)
  - fix(crepe): keep inline code inline in an added block of a diff (#2765)
  - fix(components): keep the code language picker in view (#2779)
  - fix(crepe): stop the AI session when the editor is destroyed (#2777)
  - fix(components): filter the selected code block language with the other results (#2768)
  - fix(preset-commonmark): write no node for an empty paragraph without the placeholder (#2775)
  - fix(preset-commonmark): keep shared attributes when the block type changes (#2776)
  - fix(transformer): read the line ending of preserveSource from the separators (#2774)
  - fix(core): give the sibling nodes to safe in the text handler (#2773)
  - fix(components): keep clicks in the table button group from the drag handle (#2760)
  - fix(components): keep table button clicks from activating the drag handle (#2758)
  - fix(plugin-diff): keep units and controls valid after a reject (#2751)
  - fix(plugin-diff): preserve collaborative edits during review (#2741)
  - fix(plugin-collab): fix the collab service and use the types of y-prosemirror (#2750)

  ## Chore
  - chore: bump up prosemirror-highlight version to ^0.18.2 (#2787)

  ## Docs
  - docs(crepe): document the switch of the theme at runtime (#2813)
  - docs: forbid bulk AI-generated edge case fix pull requests (#2795)

  ## Test
  - test: add the stories and the end-to-end tests of the agent session (#2763)
  - test(plugin-diff): test collaborative review with real Yjs docs (#2764)

### Patch Changes

- Updated dependencies [1613ba2]
  - @milkdown/core@7.28.0
  - @milkdown/ctx@7.28.0
  - @milkdown/exception@7.28.0
  - @milkdown/plugin-diff@7.28.0
  - @milkdown/prose@7.28.0
  - @milkdown/utils@7.28.0
