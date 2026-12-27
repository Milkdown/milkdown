---
'@milkdown/components': minor
'@milkdown/core': minor
'@milkdown/crepe': minor
'@milkdown/ctx': minor
'@milkdown/exception': minor
'@milkdown/kit': minor
'@milkdown/plugin-agent': minor
'@milkdown/plugin-automd': minor
'@milkdown/plugin-block': minor
'@milkdown/plugin-clipboard': minor
'@milkdown/plugin-collab': minor
'@milkdown/plugin-cursor': minor
'@milkdown/plugin-diff': minor
'@milkdown/plugin-emoji': minor
'@milkdown/plugin-frontmatter': minor
'@milkdown/plugin-highlight': minor
'@milkdown/plugin-history': minor
'@milkdown/plugin-indent': minor
'@milkdown/plugin-listener': minor
'@milkdown/plugin-mdx': minor
'@milkdown/plugin-prism': minor
'@milkdown/plugin-slash': minor
'@milkdown/plugin-streaming': minor
'@milkdown/plugin-tooltip': minor
'@milkdown/plugin-trailing': minor
'@milkdown/plugin-upload': minor
'@milkdown/preset-commonmark': minor
'@milkdown/preset-gfm': minor
'@milkdown/prose': minor
'@milkdown/react': minor
'@milkdown/theme-nord': minor
'@milkdown/transformer': minor
'@milkdown/utils': minor
'@milkdown/vue': minor
---

Milkdown minor version release.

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
