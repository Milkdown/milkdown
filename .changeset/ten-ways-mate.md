---
'@milkdown/components': minor
'@milkdown/core': minor
'@milkdown/crepe': minor
'@milkdown/ctx': minor
'@milkdown/exception': minor
'@milkdown/kit': minor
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

- feat(crepe): warn about a line that ends the frontmatter (#2730)
- feat(crepe): reorder the properties of the frontmatter (#2729)
- feat(crepe): add, remove and rename the properties of the frontmatter (#2728)
- feat(crepe): show the frontmatter as a table of properties (#2727)
- feat(crepe): add the frontmatter feature (#2725)
- feat(kit): export the frontmatter plugin, with docs and a story (#2724)
- feat(plugin-frontmatter): add the input rule, paste and selection handling (#2723)
- feat(plugin-frontmatter): add the commands and the getFrontmatter macro (#2722)
- feat(plugin-frontmatter): add the frontmatter node and syntax (#2721)
- feat(preset-commonmark): make the doc schema extensible (#2720)
- feat(preset-commonmark): keep the meta of a fenced code block (#2705)
- feat(crepe): add a menu to reference a footnote again (#2692)
- feat(crepe): edit a footnote in its tooltip (#2689)
- feat(preset-gfm): keep pasted footnotes apart and add a renumber command (#2688)
- feat(crepe): add footnote tooltip and definition buttons (#2687)
- feat(preset-gfm): add footnote navigation and repair commands (#2686)
- feat(crepe): style footnotes and add footnote items (#2685)
- feat(preset-gfm): add footnote input rules, command and plugin (#2684)

## Fix

- fix(preset-commonmark): keep no break in a heading of level 3 to 6 (#2742)
- fix(preset-commonmark): keep one break for a CRLF of a code block (#2744)
- fix(preset-commonmark): drop marked blank text after a trailing break (#2743)
- fix(preset-commonmark): keep the lines of a block that turns into a code block (#2740)
- fix(plugin-block): hide the handle when the document changes after the pointer left (#2739)
- fix(crepe): keep the focus in the editor when the frontmatter view goes (#2735)
- fix(plugin-diff): accept and reject touching changes as one unit (#2733)
- fix(plugin-diff): refine the rules for a rejected deletion (#2732)
- fix(plugin-streaming): keep a frontmatter when a stream makes it (#2731)
- fix(plugin-frontmatter): keep the type of the frontmatter node (#2726)
- fix(plugin-diff): reject a change that only deletes content (#2713)
- fix(transformer): give every closed mdast parent a children array (#2738)
- fix(components): do not unwrap a code block on Backspace when readonly (#2718)
- fix(components): keep table handles visible on header row horizontal edges (#2717)
- fix(components): size the table drag preview and add lines for CSS zoom (#2714)
- fix(docs): show the full types in the api pages (#2709)
- fix(preset-commonmark): register updateCodeBlockLanguageCommand (#2711)
- fix(docs): stop the build when an api page is not complete (#2708)
- fix(crepe): put the selection back after a command that changes only the document (#2706)
- fix(crepe): do not put a blob URL in the document without ImageBlock (#2704)
- fix(components): keep a diff button in place when it is pressed (#2702)
- fix(components): key diff widgets by layout and keep review ids per editor (#2703)
- fix(components): key diff widgets by the change they draw (#2701)
- fix(plugin-clipboard): keep a pasted code block or heading as a block (#2700)
- fix(core): keep the cleanup of a plugin when it is used again (#2698)
- fix(utils): fix $commandAsync deadlock and deprecate $command run (#2693)
- fix: fix input rule edge cases across commonmark, gfm, and code-block (#2678)
- fix(preset-commonmark): support balanced parentheses in insertImageInputRule (#2677)

## Chore

- chore: bump up marocchino/sticky-pull-request-comment action to v4.0.2 (#2748)
- chore(storybook): deploy storybook to Cloudflare Workers (#2747)
- chore: bump rollup to v5 and replace rollup-plugin-esbuild (#2699)
- chore: bump up all non-major dependencies (#2681)

## Test

- test(e2e): cover the frontmatter end to end (#2734)
- test(e2e): make the tests pass on WebKit on macOS (#2737)

## Build

- build(docs): replace builddocs with an own markdown renderer (#2707)

## Ci

- ci(e2e): run e2e shards in the Playwright container image (#2696)
