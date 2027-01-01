# @milkdown/preset-gfm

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
  - @milkdown/preset-commonmark@8.0.0
  - @milkdown/prose@8.0.0
  - @milkdown/transformer@8.0.0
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
  - @milkdown/preset-commonmark@7.28.1
  - @milkdown/prose@7.28.1
  - @milkdown/transformer@7.28.1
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
  - @milkdown/preset-commonmark@7.28.0
  - @milkdown/prose@7.28.0
  - @milkdown/transformer@7.28.0
  - @milkdown/utils@7.28.0

## 7.27.0

### Minor Changes

- f6045e3: Milkdown minor version release.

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

### Patch Changes

- Updated dependencies [f6045e3]
  - @milkdown/core@7.27.0
  - @milkdown/ctx@7.27.0
  - @milkdown/exception@7.27.0
  - @milkdown/preset-commonmark@7.27.0
  - @milkdown/prose@7.27.0
  - @milkdown/transformer@7.27.0
  - @milkdown/utils@7.27.0

## 7.26.1

### Patch Changes

- 496f7f9: Milkdown patch version release.

  ## Fix
  - fix(plugin-diff): settle the trailing empty paragraph when the diff is computed (#2682)
  - fix(plugin-clipboard): preserve marks when copying a single text node (#2676)
  - fix(crepe): guard top bar link item on LinkTooltip feature (#2679)
  - fix(crepe): guard toolbar link item on LinkTooltip feature (#2675)

- Updated dependencies [496f7f9]
  - @milkdown/core@7.26.1
  - @milkdown/ctx@7.26.1
  - @milkdown/exception@7.26.1
  - @milkdown/preset-commonmark@7.26.1
  - @milkdown/prose@7.26.1
  - @milkdown/transformer@7.26.1
  - @milkdown/utils@7.26.1

## 7.26.0

### Minor Changes

- 324540f: Milkdown minor version release.

  ## Feat
  - feat(components): reach the table row and column buttons from the keyboard (#2669)
  - feat(crepe): lay the editor out for a narrow screen (#2666)
  - feat(crepe): make an editor without some formats with the exclude option (#2663)
  - feat(crepe): word the AI suggestions by the locale (#2659)
  - feat(crepe): change the locale of a created editor with setLocale (#2658)
  - feat(crepe): add a locale option for the texts of the UI (#2657)
  - feat(components,crepe): name the buttons of the link tooltip and the block handle (#2656)
  - feat(crepe): make the top bar, toolbar and tables usable from the keyboard and a screen reader (#2655)
  - feat(components): add an option to turn off resizing an image block (#2652)
  - feat(crepe): set the z-index of the floating menus with a CSS variable (#2653)
  - feat(crepe): edit an MDX expression in a line in a tooltip (#2639)
  - feat(crepe): edit the code of MDX with CodeMirror (#2638)
  - feat(crepe): add a panel for the props of an MDX element (#2636)
  - feat(crepe): add the MDX feature (#2635)
  - feat(plugin-mdx): make an element when its tag is typed (#2634)
  - feat(react,vue): show MDX elements with components of the framework (#2630)
  - feat(plugin-mdx): add an option to format the message of an invalid node (#2628)
  - feat(plugin-mdx): read an invalid node again when it is fixed (#2625)
  - feat(kit): export the MDX plugin, with docs and a story (#2623)
  - feat(plugin-mdx): add the component registry, the view and commands (#2622)
  - feat(plugin-mdx): keep empty lines and the source of unchanged blocks (#2621)
  - feat(plugin-mdx): keep text that is not valid MDX (#2620)
  - feat(plugin-mdx): add the plugin with the nodes of MDX (#2619)

  ## Fix
  - fix(components): focus the editor after a keyboard add on a pointer-opened table button (#2672)
  - fix(preset-gfm): limit the size of a table made by the input rule (#2667)
  - fix(plugin-mdx): read a number literal in linear time (#2665)
  - fix(preset-gfm): drop the span of a pasted table cell (#2664)
  - fix(crepe): highlight the active line of a code block only when it is focused (#2651)
  - fix(plugin-mdx): leave a click with Shift on an element to the editor (#2645)
  - fix(plugin-mdx): keep the indent of an expression of many lines in an element (#2647)
  - fix(plugin-mdx): select an element with no content by a click and keep it selected (#2644)
  - fix(plugin-mdx): do not read a large invalid node again when the selection leaves it (#2643)
  - fix: give the plugins that were left out of the inspector their metadata (#2633)
  - fix(plugin-mdx): keep the caret on its side of an inline element (#2631)
  - fix(core): keep a create and a destroy from running at the same time (#2632)
  - fix(core): destroy the editor when the view fails to destroy (#2627)
  - fix(transformer): keep marks around a node with content (#2618)

  ## Refactor
  - refactor(components): move the core of the code block view into CodeMirrorNodeView (#2637)

  ## Perf
  - perf(plugin-block): look for the hovered block one time for each frame (#2668)

  ## Test
  - test(plugin-mdx): check empty paragraphs in tight lists and recovery past its cap (#2642)
  - test(plugin-mdx): cover braces in the alt and the title of an image (#2641)
  - test(e2e): add tests for the MDX plugin (#2629)

### Patch Changes

- Updated dependencies [324540f]
  - @milkdown/core@7.26.0
  - @milkdown/ctx@7.26.0
  - @milkdown/exception@7.26.0
  - @milkdown/preset-commonmark@7.26.0
  - @milkdown/prose@7.26.0
  - @milkdown/transformer@7.26.0
  - @milkdown/utils@7.26.0

## 7.25.0

### Minor Changes

- 743c896: Milkdown minor version release.

  ## Feat
  - feat(components): add an option to turn off table cell selection on click (#2612)
  - feat(crepe): number nested ordered lists by level (#2606)
  - feat(components): pass list nesting depth to renderLabel (#2605)

  ## Fix
  - fix(preset-commonmark): keep the block after an empty paragraph in a tight list item (#2614)
  - fix(transformer): read trailing blank text without a polynomial regex (#2613)
  - fix(crepe): keep the slash menu open when a block is added in a list item (#2609)
  - fix(preset-gfm): keep a table readable after a nested block in a tight list item (#2608)
  - fix(crepe): keep inline math when a dollar sign is typed after it (#2604)
  - fix(doc): typo in README.md for theme-nord (#2615)

### Patch Changes

- Updated dependencies [743c896]
  - @milkdown/core@7.25.0
  - @milkdown/ctx@7.25.0
  - @milkdown/exception@7.25.0
  - @milkdown/preset-commonmark@7.25.0
  - @milkdown/prose@7.25.0
  - @milkdown/transformer@7.25.0
  - @milkdown/utils@7.25.0

## 7.24.0

### Minor Changes

- 7802385: Milkdown minor version release.

  ## Feat
  - feat(utils): take the plugins of a node out of a preset (#2593)
  - feat(preset-commonmark): keep markdown the schema has no node for as text (#2592)
  - feat(preset): make the parts of a preset a public API (#2591)
  - feat(preset-commonmark): add a plugin for marks next to CJK text (#2590)
  - feat(utils): read the document in macros without a view (#2579)
  - feat(core): create an editor without a view (#2578)
  - feat(crepe): let the host render the slash menu (#2572)
  - feat(preset-gfm): add a checkbox plugin and a toggle command for tasks (#2571)
  - feat: add a headless format state and toggle commands to the presets (#2569)
  - feat: add isMarkActive and the stateUpdated listener event (#2568)
  - feat: add setMarkdown and tell listeners where a change came from (#2564)
  - feat(preset-commonmark): keep the marker of a parsed list (#2560)
  - feat(transformer): keep the source of unchanged blocks when serializing (#2558)
  - feat(core): return the original markdown when the document is not edited (#2557)

  ## Fix
  - fix(components): keep code block preview mode and height across teardown (#2599)
  - fix(preset-commonmark): keep the marker of a mark that reads back with it (#2598)
  - fix: default behaviors that downstream projects patch (#2597)
  - fix: small issues that downstream projects work around (#2596)
  - fix(core): write a mark that ends in punctuation so that it reads back (#2588)
  - fix(components): keep table drag handles working on prosemirror-view 1.43+ (#2561)

  ## Refactor
  - refactor(preset-commonmark): keep the marker of a mark in remarkMarker (#2589)
  - refactor(integrations): stop depending on crepe and kit at runtime (#2584)
  - refactor(ctx): resolve a timer without a global event (#2577)
  - refactor(crepe): read the format state and toggle through the headless API (#2570)

  ## Perf
  - perf(crepe): create the toolbar and the link tooltip on first use (#2582)
  - perf(crepe): create the block handle and the slash menu on first use (#2581)

  ## Test
  - test(e2e): wait out the focus window before moving to the line start (#2600)
  - test(crepe): destroy the editors that the specs create (#2565)

  ## Build
  - build: make the plugins of a package tree-shakable (#2586)
  - build: publish declarations that resolve under NodeNext (#2585)

### Patch Changes

- Updated dependencies [7802385]
  - @milkdown/core@7.24.0
  - @milkdown/ctx@7.24.0
  - @milkdown/exception@7.24.0
  - @milkdown/preset-commonmark@7.24.0
  - @milkdown/prose@7.24.0
  - @milkdown/transformer@7.24.0
  - @milkdown/utils@7.24.0

## 7.23.1

### Patch Changes

- 0d6d45f: Milkdown patch version release.

  ## Fix
  - fix(crepe): use the arrays in featureConfigs instead of merging them (#2550)
  - fix(crepe): let the CodeMirror theme color the code editor (#2549)
  - fix(core): escape text that ends with a space (#2548)
  - fix(components): do not show the old picture in a new image (#2547)
  - fix(components): recover when a code block fails to initialize (#2545)
  - fix(crepe): keep inline math with spaces at its ends as math after a reload (#2540)
  - fix(components): keep the alt text of a standalone image (#2521)
  - fix(plugin-slash): cancel pending debounced update in SlashProvider.hide() (#2532)
  - fix(components): restore the list item selection only onto its own document (#2522)
  - fix(components): block handle follow layout (#2523)
  - fix(utils): do not throw in insertPos block mode at top-level positions (#2530)
  - fix(components): keep newer selection when deferred table cell click fires (#2517)
  - fix(preset-gfm): preserve outer strikethrough in nested delete (#2536)
  - fix(transformer): keep the longer mark outside when two marks open together (#2537)
  - fix(preset-commonmark): preserve outer emphasis and strong marks (#2526)
  - fix(preset-commonmark): normalize moved list items at document positions (#2524)
  - fix(crepe): keep inline math followed by a digit when markdown is reopened (#2533)
  - fix(components): ignore a stale proxyDomURL answer after the src changes (#2515)

  ## Docs
  - docs: ✏️ correct $node factory parameter description (#2518)

  ## Test
  - test(crepe): mock DOM APIs that jsdom does not implement (#2512)

- Updated dependencies [0d6d45f]
  - @milkdown/core@7.23.1
  - @milkdown/ctx@7.23.1
  - @milkdown/exception@7.23.1
  - @milkdown/preset-commonmark@7.23.1
  - @milkdown/prose@7.23.1
  - @milkdown/transformer@7.23.1
  - @milkdown/utils@7.23.1

## 7.23.0

### Minor Changes

- 8068e9c: Milkdown patch version release.

  ## Feat
  - feat(crepe): switch the code block theme at runtime (#2489)

  ## Fix
  - fix(preset-commonmark): keep hardbreak attrs and map the step range when clearing marks (#2498)
  - fix(preset-commonmark): keep remarkLineBreak linear on long runs of spaces (#2504)
  - fix(crepe): keep prices like $5 and $10 from becoming inline math (#2497)
  - fix(crepe): show the top bar items again after a readonly round trip (#2496)

  ## Chore
  - chore: bump up postcss-nested version to v9 (#2500)

  ## Ci
  - ci: key the Playwright browser cache on the runner image (#2509)

### Patch Changes

- Updated dependencies [8068e9c]
  - @milkdown/core@7.23.0
  - @milkdown/ctx@7.23.0
  - @milkdown/exception@7.23.0
  - @milkdown/preset-commonmark@7.23.0
  - @milkdown/prose@7.23.0
  - @milkdown/transformer@7.23.0
  - @milkdown/utils@7.23.0

## 7.22.3

### Patch Changes

- ed370e3: Milkdown patch version release.

  ## Fix
  - fix(components): stop non-interactive list markers from swallowing pointer events (#2471)
  - fix(deps): update markdown serializer for stable autolinks (#2482)
  - fix(preset-commonmark): read an absent image title as an empty string (#2478)
  - fix(plugin-tooltip): a throttled update must not skip a real state change (#2485)

  ## Chore
  - chore: bump up all non-major dependencies (#2479)

  ## Perf
  - perf(components): restore list item caret once per view per frame (#2484)

- Updated dependencies [ed370e3]
  - @milkdown/core@7.22.3
  - @milkdown/ctx@7.22.3
  - @milkdown/exception@7.22.3
  - @milkdown/preset-commonmark@7.22.3
  - @milkdown/prose@7.22.3
  - @milkdown/transformer@7.22.3
  - @milkdown/utils@7.22.3

## 7.22.2

### Patch Changes

- 0c2f425: Milkdown patch version release.

  ## Feat
  - feat(preset-commonmark): make block container types extensible via ctx (#2465)

  ## Fix
  - fix(ctx): clear the timeout when a timer settles (#2473)
  - fix: keep user-authored inline br when loading markdown (#2463)
  - fix(plugin-streaming): parse inline math in streamed content (#2464)

  ## Chore
  - chore: bump up all dependencies (#2459)
  - chore: bump up prosemirror-highlight version to ^0.16.0 (#2460)
  - chore: bump up vitest version to v4.1.11 [SECURITY] (#2474)

  ## Docs
  - docs: apply a comment writing standard across the repo (#2468)

  ## Test
  - test(preset-commonmark): pin fragment serialization semantics (#2466)

- Updated dependencies [0c2f425]
  - @milkdown/core@7.22.2
  - @milkdown/ctx@7.22.2
  - @milkdown/exception@7.22.2
  - @milkdown/preset-commonmark@7.22.2
  - @milkdown/prose@7.22.2
  - @milkdown/transformer@7.22.2
  - @milkdown/utils@7.22.2

## 7.22.1

### Patch Changes

- 2c5f128: Milkdown patch version release.

  ## Fix
  - fix(components): sync readonly code block updates (#2455)
  - fix: keep the dragged node on view.dragging when using the block handle (#2452)
  - fix(preset-commonmark): make the inline code mark not inclusive (#2451)
  - fix(prose): respect inline code in mark input rules (#2445)

  ## Chore
  - chore: Lock file maintenance (#2453)
  - chore: bump up pkg-pr-new version to ^0.0.87 (#2450)
  - chore: bump up dompurify version to v3.4.13 [SECURITY] (#2448)
  - chore: bump up all non-major dependencies (#2444)
  - chore: bump up pnpm to v11.19.0 (#2443)

- Updated dependencies [2c5f128]
  - @milkdown/core@7.22.1
  - @milkdown/ctx@7.22.1
  - @milkdown/exception@7.22.1
  - @milkdown/preset-commonmark@7.22.1
  - @milkdown/prose@7.22.1
  - @milkdown/transformer@7.22.1
  - @milkdown/utils@7.22.1

## 7.22.0

### Minor Changes

- bd890e0: Milkdown minor release.

  ## Feat
  - feat(crepe): expose the AI feature to a custom toolbar (#2438)
  - feat(crepe): derive toolbar shortcuts from keymaps (#2437)
  - feat(crepe): give toolbar items an accessible name (#2435)
  - feat(crepe): add --crepe-base-font-size theme variable (#2432)
  - feat(crepe): allow configuring slash menu root and floating options (#2426)

  ## Fix
  - fix(docs): pin builddocs to 1.x to fix api docs build (#2442)
  - fix(prism): re-highlight non-first code blocks on language change (#2440)
  - fix(preset): anchor mark input rules to the cursor to prevent paste corruption (#2433)
  - fix: preserve schema registration order in extendSchema (#2370) (#2429)
  - fix: track innerView.value for reactive re-render in latex inline tooltip (#2425)
  - fix: give internal input elements a unique id (#2416) (#2424)
  - fix: store list spread attribute as boolean (#2419) (#2423)
  - fix: use TextSelection.between for list item cursor placement (#2422)
  - fix: resolve list item selection against current doc (#2412)

  ## Refactor
  - refactor(crepe): forward block handle options explicitly (#2427)

  ## Perf
  - perf: reduce per-keystroke cost in keepTableAlignPlugin and prismPlugin (#2436)

  ## Build
  - build: upgrade to typescript 7 native compiler (#2418)

  ## Ci
  - ci(e2e): cache Playwright browsers and merge shard reports (#2431)

### Patch Changes

- Updated dependencies [bd890e0]
  - @milkdown/core@7.22.0
  - @milkdown/ctx@7.22.0
  - @milkdown/exception@7.22.0
  - @milkdown/preset-commonmark@7.22.0
  - @milkdown/prose@7.22.0
  - @milkdown/transformer@7.22.0
  - @milkdown/utils@7.22.0

## 7.21.3

### Patch Changes

- 95b07b9: Milkdown fix version release.

  ## Feat
  - feat: add getMarkRange and selection snapshot test DSL to prose toolkit (#2406)

  ## Fix
  - fix: cancel list item RAF on destroy (#2409)
  - fix: sanitize unsafe link hrefs and emoji html to prevent stored XSS (#2410)
  - fix: serialize marks spanning multiple nodes as one continuous span (#2405)
  - fix: renovate config

- Updated dependencies [95b07b9]
  - @milkdown/core@7.21.3
  - @milkdown/ctx@7.21.3
  - @milkdown/exception@7.21.3
  - @milkdown/preset-commonmark@7.21.3
  - @milkdown/prose@7.21.3
  - @milkdown/transformer@7.21.3
  - @milkdown/utils@7.21.3

## 7.21.2

### Patch Changes

- 3a54037: Milkdown patch version release.

  ## Fix
  - fix: import Fragment in image-input to fix paste link error (#2325) (#2386)
  - fix: link tooltip empty-selection insert and outside-click dismiss (#2385)
  - fix: cancel pending listener debounce on editor destroy (#2356) (#2384)
  - fix: avoid importing katex in toolbar when latex feature is disabled (#2383)

- Updated dependencies [3a54037]
  - @milkdown/core@7.21.2
  - @milkdown/ctx@7.21.2
  - @milkdown/exception@7.21.2
  - @milkdown/preset-commonmark@7.21.2
  - @milkdown/prose@7.21.2
  - @milkdown/transformer@7.21.2
  - @milkdown/utils@7.21.2

## 7.21.1

### Patch Changes

- a612984: Milkdown patch version release.

  ## Fix
  - fix(crepe): avoid polynomial ReDoS when normalizing provider baseURL (#2366)
  - fix(components): lazy-init SVG sanitizer to keep preview-panel SSR-safe (#2365)

  ## Chore
  - chore(deps): bump fast-uri to 3.1.2 to patch GHSA-v39h-62p7-jpjc (#2367)
  - chore: Pin dependencies (#2364)
  - chore: config renovate to pin github actions (#2363)

- Updated dependencies [a612984]
  - @milkdown/core@7.21.1
  - @milkdown/ctx@7.21.1
  - @milkdown/exception@7.21.1
  - @milkdown/preset-commonmark@7.21.1
  - @milkdown/prose@7.21.1
  - @milkdown/transformer@7.21.1
  - @milkdown/utils@7.21.1

## 7.21.0

### Minor Changes

- 9fc90c6: Milkdown minor version release.

  The integration of AI features into the Milkdown editor.

  ## Feat
  - feat(crepe): add OpenAI and Anthropic AI providers (#2355)
  - feat: ship UI surfaces for the AI feature (#2350)
  - feat: expose onError callback for AI feature (#2338)
  - feat: replace-selection mode for streaming plugin (#2335)
  - feat: merge Diff+Streaming into CrepeFeature.AI with provider integration (#2330)
  - feat: per-block diff for the range option (#2329)
  - feat: per-block diff via LCS matching (#2328)
  - feat: add insert-at-cursor mode for streaming plugin (#2318)
  - feat: add support for diff rendering, apply and reject (#2312)

  ## Fix
  - fix(crepe): preserve marks in AI selection for single-paragraph ranges (#2359)
  - fix(inline-latex): should not show edit tooltip for readonly mode (#2348)
  - fix(components): allow foreignObject in code block preview for Mermaid v11+ flowcharts (#2332)
  - fix: improve diff rendering for cross-boundary changes, empty widgets, and block deletions (#2324)

  ## Docs
  - docs(crepe): document built-in OpenAI / Anthropic providers (#2357)
  - docs(crepe): document AI feature UI surfaces and config (#2354)
  - docs: ✏️ fix crepe mismatch

  ## Refactor
  - refactor: remove broken config options from diff and streaming plugins (#2333)

  ## Perf
  - perf: lazy initialize CodeMirror for off-screen code blocks (#2313)

### Patch Changes

- Updated dependencies [9fc90c6]
  - @milkdown/core@7.21.0
  - @milkdown/ctx@7.21.0
  - @milkdown/exception@7.21.0
  - @milkdown/preset-commonmark@7.21.0
  - @milkdown/prose@7.21.0
  - @milkdown/transformer@7.21.0
  - @milkdown/utils@7.21.0

## 7.20.0

### Minor Changes

- e137982: Milkdown minor version release.

  ## Feat
  - feat: add support for top bar (#2300)
  - feat(crepe): integrate upload plugin in crepe (#2301)
  - feat(image-block): add maxWidth and maxHeight config options (#2291)

  ## Fix
  - fix(preset-commonmark): ordered list label ignores start attribute (#2302)
  - fix(prose): fix Enter key in lists on Chrome Android (#2293)
  - fix(preset-commonmark): preserve ordered list custom start number (#2292)

  ## Refactor
  - refactor: fix some useless checks (#2298)
  - refactor: use a meaningful function to explain why we need h and fragment (#2297)

  ## Ci
  - ci: remove eslint (#2290)

### Patch Changes

- Updated dependencies [e137982]
  - @milkdown/core@7.20.0
  - @milkdown/ctx@7.20.0
  - @milkdown/exception@7.20.0
  - @milkdown/preset-commonmark@7.20.0
  - @milkdown/prose@7.20.0
  - @milkdown/transformer@7.20.0
  - @milkdown/utils@7.20.0

## 7.19.2

### Patch Changes

- 39f9064: Milkdown patch version release.

  ## Fix
  - fix(plugin-clipboard, preset-gfm): fix pasting multiple tables from Google Docs (#2286)

- Updated dependencies [39f9064]
  - @milkdown/core@7.19.2
  - @milkdown/ctx@7.19.2
  - @milkdown/exception@7.19.2
  - @milkdown/preset-commonmark@7.19.2
  - @milkdown/prose@7.19.2
  - @milkdown/transformer@7.19.2
  - @milkdown/utils@7.19.2

## 7.19.1

### Patch Changes

- b22143f: Milkdown patch version release.

  ## Fix
  - fix(preset-gfm): incorrect table parsing when pasting from Google Docs (#2283)
  - fix(transformer): inline code with bold/italic marks produces wrong markdown (#2281)
  - fix(preset-gfm): add empty content guard to table_header_row serializer (#2279)
  - fix(plugin-listener): listener bug regards to debounce in react (#2268)

  ## Chore
  - chore: bump up sugar-high version to v1 (#2280)
  - chore: bump up dompurify version to v3.3.2 [SECURITY] (#2267)

- Updated dependencies [b22143f]
  - @milkdown/core@7.19.1
  - @milkdown/ctx@7.19.1
  - @milkdown/exception@7.19.1
  - @milkdown/preset-commonmark@7.19.1
  - @milkdown/prose@7.19.1
  - @milkdown/transformer@7.19.1
  - @milkdown/utils@7.19.1

## 7.19.0

### Minor Changes

- cf36326: Milkdown minor version release.

  ## Feat
  - feat: 🎸 add optional onImageLoadError callback for image-block (#2251)

  ## Fix
  - fix: exports of crepe package point at incorrect path (#2252)

### Patch Changes

- Updated dependencies [cf36326]
  - @milkdown/core@7.19.0
  - @milkdown/ctx@7.19.0
  - @milkdown/exception@7.19.0
  - @milkdown/preset-commonmark@7.19.0
  - @milkdown/prose@7.19.0
  - @milkdown/transformer@7.19.0
  - @milkdown/utils@7.19.0

## 7.18.0

### Minor Changes

- 3abf96e: Milkdown minor release.

  ## Feat
  - feat: implement robust email autolinking with new regexps and comprehensive E2E tests (#2217)
  - feat: tooltip auto update (#2204)

  ## Fix
  - fix: handle dom tables properly when copy pasting (#2206)
  - fix(plugin-block): add dragend event listener to block handle element (#2199)
  - fix: simplify icon rendering by removing unnecessary ref and using innerHTML directly (#2200)
  - fix: storybook vite config (#2198)

### Patch Changes

- Updated dependencies [3abf96e]
  - @milkdown/core@7.18.0
  - @milkdown/ctx@7.18.0
  - @milkdown/exception@7.18.0
  - @milkdown/preset-commonmark@7.18.0
  - @milkdown/prose@7.18.0
  - @milkdown/transformer@7.18.0
  - @milkdown/utils@7.18.0

## 7.17.3

### Patch Changes

- 1b7dcbc: Milkdown patch version release.

  ## Feat
  - feat: add extra params & config for uploader (#2184)

  ## Fix
  - fix: previewLabel was always hidden (#2192)
  - fix: use divs instead of nested buttons (#2189)
  - fix: listener triggered when stored marks set (#2181)

- Updated dependencies [1b7dcbc]
  - @milkdown/core@7.17.3
  - @milkdown/ctx@7.17.3
  - @milkdown/exception@7.17.3
  - @milkdown/preset-commonmark@7.17.3
  - @milkdown/prose@7.17.3
  - @milkdown/transformer@7.17.3
  - @milkdown/utils@7.17.3

## 7.17.2

### Patch Changes

- 998d472: Milkdown patch version release.

  ## Feat
  - feat: upgrade prosemirror packages versions (#2177)

  ## Fix
  - fix: 🐛 Submit button on the inline edit confirm button (#2163)

- Updated dependencies [998d472]
  - @milkdown/core@7.17.2
  - @milkdown/ctx@7.17.2
  - @milkdown/exception@7.17.2
  - @milkdown/preset-commonmark@7.17.2
  - @milkdown/prose@7.17.2
  - @milkdown/transformer@7.17.2
  - @milkdown/utils@7.17.2

## 7.17.1

### Patch Changes

- bf8b561: Milkdown patch version release

  ## Ci
  - ci: 🎡 release with OIDC

  This version does not contain any user-facing changes.
  We've migrated our release workflow to use OpenID Connect (OIDC) for authentication. This change enhances security by eliminating the need for long-lived personal access tokens, thereby reducing the risk of token leakage. The new setup allows GitHub Actions to securely authenticate with our package registry using short-lived tokens, ensuring a more robust and secure release process.

- Updated dependencies [bf8b561]
  - @milkdown/core@7.17.1
  - @milkdown/ctx@7.17.1
  - @milkdown/exception@7.17.1
  - @milkdown/preset-commonmark@7.17.1
  - @milkdown/prose@7.17.1
  - @milkdown/transformer@7.17.1
  - @milkdown/utils@7.17.1

## 7.17.0

### Minor Changes

- 4ced9da: Milkdown minor release.

  ## Feat
  - feat: 🎸 add paste rule (#2126)
  - feat: support to render async preview in code block (#2117)

### Patch Changes

- Updated dependencies [4ced9da]
  - @milkdown/core@7.17.0
  - @milkdown/ctx@7.17.0
  - @milkdown/exception@7.17.0
  - @milkdown/preset-commonmark@7.17.0
  - @milkdown/prose@7.17.0
  - @milkdown/transformer@7.17.0
  - @milkdown/utils@7.17.0

## 7.16.0

### Minor Changes

- 1d330d7: Milkdown minor version release.

  ## Feat
  - feat: add drop indicator plugin (#2097)
  - feat: add new highlight plugin (#2067)

  ## Fix
  - fix: 🐛 image proxy time sequence (#2110)
  - fix: 🐛 missing doc tag for highlight plugin

  ## Chore
  - chore: 🤖 enable knip and remove dead code and export (#2099)

  ## Refactor
  - refactor: 💡 use api from prosemirror-tables (#2083)

  ## Test
  - test: 💍 improve unit test of transformer (#2109)

  ## Ci
  - ci: 🎡 add pkg-pr-new (#2082)

### Patch Changes

- Updated dependencies [1d330d7]
  - @milkdown/core@7.16.0
  - @milkdown/ctx@7.16.0
  - @milkdown/exception@7.16.0
  - @milkdown/preset-commonmark@7.16.0
  - @milkdown/prose@7.16.0
  - @milkdown/transformer@7.16.0
  - @milkdown/utils@7.16.0

## 7.15.5

### Patch Changes

- 331415a: Milkdown patch release version.

  ## Fix
  - fix: temporary fix for vue bug (#2075)

- Updated dependencies [331415a]
  - @milkdown/core@7.15.5
  - @milkdown/ctx@7.15.5
  - @milkdown/exception@7.15.5
  - @milkdown/preset-commonmark@7.15.5
  - @milkdown/prose@7.15.5
  - @milkdown/transformer@7.15.5
  - @milkdown/utils@7.15.5

## 7.15.4

### Patch Changes

- d5057e1: Milkdown patch version release.

  ## Fix
  - fix: 🐛 config merge should not merge array in crepe (#2066)
  - fix: 🐛 encode entity for trailing space (#2058)

  ## Refactor
  - refactor: 💡 improve type of clipboard plugin

- Updated dependencies [d5057e1]
  - @milkdown/core@7.15.4
  - @milkdown/ctx@7.15.4
  - @milkdown/exception@7.15.4
  - @milkdown/preset-commonmark@7.15.4
  - @milkdown/prose@7.15.4
  - @milkdown/transformer@7.15.4
  - @milkdown/utils@7.15.4

## 7.15.3

### Patch Changes

- 23f6a20: Milkdown patch version release.

  ## Fix
  - fix: 🐛 doc mismatch when mounting doc with list item (#2048)

  ## Refactor
  - refactor: 💡 replace all lodash libraries with lodash-es (#2050)

- Updated dependencies [23f6a20]
  - @milkdown/core@7.15.3
  - @milkdown/ctx@7.15.3
  - @milkdown/exception@7.15.3
  - @milkdown/preset-commonmark@7.15.3
  - @milkdown/prose@7.15.3
  - @milkdown/transformer@7.15.3
  - @milkdown/utils@7.15.3

## 7.15.2

### Patch Changes

- c8fcf84: Milkdown patch version release.

  ## Fix
  - fix: 🐛 list component mount logic on safari (#2042)
  - fix: 🐛 html in blockquote error (#2041)
  - fix: 🐛 improve input rule of strong mark (#2036)
  - fix: 🐛 trikethrough matching on intra-word tilde (#2031)
  - fix: 🐛 emphasis matching on intra-word underscores (#2029)
  - fix: 🐛 copy link event binding error (#2019)

  ## Refactor
  - refactor: 💡 improve implementation of table dnd (#2017)

  ## Test
  - test: 💍 add test case for trim spaces (#2035)
  - test: 💍 add e2e for table (#2023)

- Updated dependencies [c8fcf84]
  - @milkdown/core@7.15.2
  - @milkdown/ctx@7.15.2
  - @milkdown/exception@7.15.2
  - @milkdown/preset-commonmark@7.15.2
  - @milkdown/prose@7.15.2
  - @milkdown/transformer@7.15.2
  - @milkdown/utils@7.15.2

## 7.15.1

### Patch Changes

- 547cb65: Milkdown patch version release.

  ## Fix
  - fix: 🐛 CJK heading id (#2012)
  - fix: 🐛 prop copyIcon type error (#2010)

- Updated dependencies [547cb65]
  - @milkdown/core@7.15.1
  - @milkdown/ctx@7.15.1
  - @milkdown/exception@7.15.1
  - @milkdown/preset-commonmark@7.15.1
  - @milkdown/prose@7.15.1
  - @milkdown/transformer@7.15.1
  - @milkdown/utils@7.15.1

## 7.15.0

### Minor Changes

- 941d1ba: Milkdown minor release.

  ## Feat
  - feat: 🎸 support extend a extended schema (#2001)
  - feat: 🎸 reduce link preview delay
  - feat: 🎸 new keymap manager (#1988)
  - feat: 🎸 support copy to clipboard for code block (#1944)

  ## Fix
  - fix: 🐛 emoji crash if not available in twemoji (#1999)
  - fix: 🐛 table shortcut priority (#1998)
  - fix: 🐛 should hide placeholder in readonly mode (#1994)
  - fix: 🐛 vue test warning (#1979)
  - fix: 🐛 flaky unit test

  ## Docs
  - docs: ✏️ update documentations for components (#2003)

### Patch Changes

- Updated dependencies [941d1ba]
  - @milkdown/core@7.15.0
  - @milkdown/ctx@7.15.0
  - @milkdown/exception@7.15.0
  - @milkdown/preset-commonmark@7.15.0
  - @milkdown/prose@7.15.0
  - @milkdown/transformer@7.15.0
  - @milkdown/utils@7.15.0

## 7.14.0

### Minor Changes

- 98178f3: Milkdown minor release.

  ## Feat
  - feat: 🎸 add some useful macros (#1975)
  - feat: 🎸 expose block handle config for crepe (#1974)

  ## Ci
  - ci: 🎡 fix flaky test

### Patch Changes

- Updated dependencies [98178f3]
  - @milkdown/core@7.14.0
  - @milkdown/ctx@7.14.0
  - @milkdown/exception@7.14.0
  - @milkdown/preset-commonmark@7.14.0
  - @milkdown/prose@7.14.0
  - @milkdown/transformer@7.14.0
  - @milkdown/utils@7.14.0

## 7.13.2

### Patch Changes

- 7c7de47: Milkdown patch version release.

  ## Fix
  - fix: 🐛 overflow codemirror scroll to top (#1967)
  - fix: 🐛 polynomial-redos (#1965)
  - fix: 🐛 debounce and throttle not call as expected (#1961)

  ## Chore
  - chore: bump up oxlint version to v1 (#1962)

  ## Ci
  - ci: 🎡 enable codeql
  - ci: 🎡 fix flaky vitest (#1960)

- Updated dependencies [7c7de47]
  - @milkdown/core@7.13.2
  - @milkdown/ctx@7.13.2
  - @milkdown/exception@7.13.2
  - @milkdown/preset-commonmark@7.13.2
  - @milkdown/prose@7.13.2
  - @milkdown/transformer@7.13.2
  - @milkdown/utils@7.13.2

## 7.13.1

### Patch Changes

- 35c3a33: Milkdown patch version release.

  ## Fix
  - fix: 🐛 blockConfig not found error (#1958)

- Updated dependencies [35c3a33]
  - @milkdown/core@7.13.1
  - @milkdown/ctx@7.13.1
  - @milkdown/exception@7.13.1
  - @milkdown/preset-commonmark@7.13.1
  - @milkdown/prose@7.13.1
  - @milkdown/transformer@7.13.1
  - @milkdown/utils@7.13.1

## 7.13.0

### Minor Changes

- 327e89a: Milkdown minor release.

  ## Feat
  - feat: 🎸 improve the block menu config api (#1953)
  - feat: 🎸 add commands to update block and range (#1952)
  - feat: 🎸 expose builder in toolbar config (#1950)
  - feat: 🎸 add selected command (#1947)
  - feat: 🎸 add toggle link command (#1946)
  - feat: 🎸 add latex toggle command (#1945)

  ## Docs
  - docs: ✏️ update readme

  ## Refactor
  - refactor: 💡 use group builder to build toolbar (#1949)

  ## Test
  - test: 💍 fix flaky e2e

  ## Ci
  - ci: 🎡 wrong playwright test result path

### Patch Changes

- Updated dependencies [327e89a]
  - @milkdown/core@7.13.0
  - @milkdown/ctx@7.13.0
  - @milkdown/exception@7.13.0
  - @milkdown/preset-commonmark@7.13.0
  - @milkdown/prose@7.13.0
  - @milkdown/transformer@7.13.0
  - @milkdown/utils@7.13.0

## 7.12.1

### Patch Changes

- 9767b9b: Milkdown patch version release.

  ## Fix
  - fix: 🐛 crepe rollup wrong config

- Updated dependencies [9767b9b]
  - @milkdown/core@7.12.1
  - @milkdown/ctx@7.12.1
  - @milkdown/exception@7.12.1
  - @milkdown/preset-commonmark@7.12.1
  - @milkdown/prose@7.12.1
  - @milkdown/transformer@7.12.1
  - @milkdown/utils@7.12.1

## 7.12.0

### Minor Changes

- 9cb2a8b: Milkdown minor version release.

  ## Feat
  - feat: 🎸 support crepe builder (#1926, #1928)

  ## Fix
  - fix: 🐛 should focus editor when clicking todo list (#1929)

  ## Chore
  - chore: add vercel oss program badge in readme

  ## Refactor
  - refactor: 💡 use string instead of function for icons (#1927)

### Patch Changes

- Updated dependencies [9cb2a8b]
  - @milkdown/core@7.12.0
  - @milkdown/ctx@7.12.0
  - @milkdown/exception@7.12.0
  - @milkdown/preset-commonmark@7.12.0
  - @milkdown/prose@7.12.0
  - @milkdown/transformer@7.12.0
  - @milkdown/utils@7.12.0

## 7.11.1

### Patch Changes

- 395425b: Milkdown patch version release.

  ## Fix
  - fix: 🐛 missing style for codemirror search panel (#1910)
  - fix: 🐛 should also export crepe reset css (#1909)

  ## Docs
  - docs: ✏️ add api reference for crepe editor (#1908)

- Updated dependencies [395425b]
  - @milkdown/core@7.11.1
  - @milkdown/ctx@7.11.1
  - @milkdown/exception@7.11.1
  - @milkdown/preset-commonmark@7.11.1
  - @milkdown/prose@7.11.1
  - @milkdown/transformer@7.11.1
  - @milkdown/utils@7.11.1

## 7.11.0

### Minor Changes

- f890c3e: Milkdown minor version release.

  ## Feat
  - feat: 🎸 add inline support for insert macro (#1901)
  - feat: add selection change event in listern plugin (#1900)

  ## Fix
  - fix: 🐛 slashMenuTextLabel config attribute (#1904)
  - fix: possible empty code language attribute (#1898)

### Patch Changes

- Updated dependencies [f890c3e]
  - @milkdown/core@7.11.0
  - @milkdown/ctx@7.11.0
  - @milkdown/exception@7.11.0
  - @milkdown/preset-commonmark@7.11.0
  - @milkdown/prose@7.11.0
  - @milkdown/transformer@7.11.0
  - @milkdown/utils@7.11.0

## 7.10.5

### Patch Changes

- ba00e24: Milkdown patch version release.

  ## Docs
  - docs: add deep wiki link in readme

  ## Fix
  - fix: 🐛 set readonly mode before editor loaded will cause error (#1890)

  ## Refactor
  - refactor: 💡 use clipboard serialized from prosemirror (#1890)

- Updated dependencies [ba00e24]
  - @milkdown/core@7.10.5
  - @milkdown/ctx@7.10.5
  - @milkdown/exception@7.10.5
  - @milkdown/preset-commonmark@7.10.5
  - @milkdown/prose@7.10.5
  - @milkdown/transformer@7.10.5
  - @milkdown/utils@7.10.5

## 7.10.4

### Patch Changes

- bf55842: Milkdown patch version release.

  ## Fix
  - fix: 🐛 readonly mode for code block component (#1886)
  - fix: 🐛 check max valid position when updating slash menu (#1885)

- Updated dependencies [bf55842]
  - @milkdown/core@7.10.4
  - @milkdown/ctx@7.10.4
  - @milkdown/exception@7.10.4
  - @milkdown/preset-commonmark@7.10.4
  - @milkdown/prose@7.10.4
  - @milkdown/transformer@7.10.4
  - @milkdown/utils@7.10.4

## 7.10.3

### Patch Changes

- 36f9673: Milkdown patch version release.

  ## Fix
  - fix: 🐛 should hide toolbar when link tooltip is shown (#1871)
  - fix: 🐛 nord theme in nuxt (#1869)

- Updated dependencies [36f9673]
  - @milkdown/core@7.10.3
  - @milkdown/ctx@7.10.3
  - @milkdown/exception@7.10.3
  - @milkdown/preset-commonmark@7.10.3
  - @milkdown/prose@7.10.3
  - @milkdown/transformer@7.10.3
  - @milkdown/utils@7.10.3

## 7.10.2

### Patch Changes

- 231c534: Milkdown patch version release.

  ## Fix
  - fix: 🐛 slash menu icon style (#1862)
  - fix: 🐛 crepe slash menu and toolbar z-index (#1864)

  ## Chore
  - chore: improve comments

  ## Docs
  - docs: ✏️ add api docs folder (#1860)

- Updated dependencies [231c534]
  - @milkdown/core@7.10.2
  - @milkdown/ctx@7.10.2
  - @milkdown/exception@7.10.2
  - @milkdown/preset-commonmark@7.10.2
  - @milkdown/prose@7.10.2
  - @milkdown/transformer@7.10.2
  - @milkdown/utils@7.10.2

## 7.10.1

### Patch Changes

- 02a756a: Milkdown patch version release.

  ## Fix
  - fix: missing command chain tsdoc (#1857)

- Updated dependencies [02a756a]
  - @milkdown/core@7.10.1
  - @milkdown/ctx@7.10.1
  - @milkdown/exception@7.10.1
  - @milkdown/preset-commonmark@7.10.1
  - @milkdown/prose@7.10.1
  - @milkdown/transformer@7.10.1
  - @milkdown/utils@7.10.1

## 7.10.0

### Minor Changes

- 3296822: Milkdown minor version release.

  ## Feat
  - feat: 🎸 add command inline and chain (#1852)

  ## Fix
  - fix: 🐛 list item component should be focused when created (#1854)

### Patch Changes

- Updated dependencies [3296822]
  - @milkdown/core@7.10.0
  - @milkdown/ctx@7.10.0
  - @milkdown/exception@7.10.0
  - @milkdown/preset-commonmark@7.10.0
  - @milkdown/prose@7.10.0
  - @milkdown/transformer@7.10.0
  - @milkdown/utils@7.10.0

## 7.9.1

### Patch Changes

- fa3be68: Milkdown patch version release.

  ## Fix
  - fix: empty table row (#1849)
  - fix: empty line in list (#1848)

  ## Chore
  - chore: cleanup unused dependencies (#1846)
  - chore: bump up vite version to v6.3.4 [SECURITY] (#1844)
  - chore: bump up pnpm to v10.10.0 (#1837)

  ## Docs
  - docs: update jetbrains brand links in readme (#1840)

- Updated dependencies [fa3be68]
  - @milkdown/core@7.9.1
  - @milkdown/ctx@7.9.1
  - @milkdown/exception@7.9.1
  - @milkdown/preset-commonmark@7.9.1
  - @milkdown/prose@7.9.1
  - @milkdown/transformer@7.9.1
  - @milkdown/utils@7.9.1

## 7.9.0

### Minor Changes

- dc7f7ae: Milkdown minor release.

  ## Feat
  - feat: 🎸 enable floating-ui's shift plugin for tooltip by default (#1800), thanks to @KBHertzog.

  ### Security
  - feat: 🎸 santinize url input (#1808)
  - feat: 🎸 add validate props for schema (#1810)

  ### Vue Migration

  If you have a custom stylesheet, you'll need to change the selectors from `milkdown-xxx` to `.milkdown-xxx` because we don't use webcomponents anymore.

  Here's a list of all the class-based selectors currently in use that you should use instead of web components:

  - `.milkdown-code-block` - For code blocks
  - `.milkdown-image-block` - For image blocks
  - `.milkdown-image-inline` - For inline images
  - `.milkdown-block-handle` - For block handles
  - `.milkdown-slash-menu` - For slash commands menu
  - `.milkdown-toolbar` - For the editor toolbar
  - `.milkdown-link-preview` - For link previews
  - `.milkdown-link-edit` - For link editing
  - `.milkdown-latex-inline-edit` - For LaTeX editing
  - `.milkdown-table-block` - For tables
  - `.milkdown-list-item-block` - For list items
  - feat: 🎸 migrate toolbar to vue (#1827)
  - feat: 🎸 migrate latex to vue (#1826)
  - feat: 🎸 migrate slash menu to vue (#1825)
  - feat: 🎸 migrate drag handle component to vue (#1824)
  - feat: 🎸 migrate table component to vue (#1821)
  - feat: 🎸 migrate list item component to vue (#1820)
  - feat: 🎸 migrate link tooltip to vue (#1807)
  - feat: 🎸 migrate code block to vue (#1806)
  - feat: 🎸 migrate image inline to vue (#1804)
  - feat: 🎸 migrate image block to vue (#1803)

  ### Dev
  - feat: 🎸 workspace generator (#1795)

  ## Fix
  - fix: 🐛 missing table component cleanup (#1823)
  - fix: 🐛 crepe list item cursor style
  - fix: 🐛 crepe vue unmount error (#1818)
  - fix: 🐛 preserve empty line exception and behavior (#1814)

  ## Chore
  - chore: 🤖 migrate playground to vue (#1828)
  - chore: 🤖 bring back build scripts (#1822)
  - chore: 🤖 bump up prosemirror tables version
  - chore: 🤖 rollup jsx files (#1819)
  - chore: 🤖 bump up pnpm to v10.8.1 (#1815)
  - chore: 🤖 bump up vite version to v6.2.6 [SECURITY] (#1802)
  - chore: 🤖 fix publish
  - chore: 🤖 remove nx (#1794)
  - chore: 🤖 remove packges level dev pack (#1790)
  - chore: 🤖 update prettier config
  - chore: 🤖 fix workspace version
  - chore: 🤖 optimize build script (#1788)

  ## Ci
  - ci: 🎡 add codegen in fix ci (#1805)
  - ci: 🎡 add eslint to lint errors not supported by oxlint (#1812)

### Patch Changes

- Updated dependencies [dc7f7ae]
  - @milkdown/core@7.9.0
  - @milkdown/ctx@7.9.0
  - @milkdown/exception@7.9.0
  - @milkdown/preset-commonmark@7.9.0
  - @milkdown/prose@7.9.0
  - @milkdown/transformer@7.9.0
  - @milkdown/utils@7.9.0

## 7.8.0

### Minor Changes

- eeb7c58: Milkdown minor version release.

  ## Feat
  - feat: 🎸 add bike-style virtual cursor (#1770)

  ## Fix
  - fix: crepe inline code padding
  - fix: 🐛 google doc paste (#1773)
  - fix: 🐛 should not display slash menu if has following chars (#1772)
  - fix: remove inline code mark inclusive config (#1771)

  ## Chore
  - chore: remove deprecated diagram package (#1786)

### Patch Changes

- Updated dependencies [eeb7c58]
  - @milkdown/exception@7.8.0
  - @milkdown/utils@7.8.0

## 7.7.0

### Minor Changes

- 58e628c: Milkdown minor release.

  ## Feat
  - feat: add preserve empty line plugin (#1765)
  - feat: check for isImageBlockEnabled and isTableEnabled (#1761)

  ## Fix
  - fix: 🐛 backward select text in table cell (#1766)
  - fix: table enter and minimal rows (#1738)

  ## Chore
  - chore: update readme

  ## Style
  - style: 💄 enable more oxlint rules (#1767)

### Patch Changes

- Updated dependencies [58e628c]
  - @milkdown/exception@7.7.0
  - @milkdown/utils@7.7.0

## 7.6.4

### Patch Changes

- fbd3cf7: Milkdown patch version release.

  ## Fix
  - fix: multi block handle (#1731)
  - fix: should not support blockquote in list (#1730)
  - fix: image upload button stop working when selected (#1718)
  - fix: should disable image resizer for readonly mode (#1717)

  ## Chore
  - chore: bump up refractor version to v5 (#1727)
  - chore: bump up shiki version to v3 (#1691)

  ## Build
  - build: disable minification #1709 (#1710)

- Updated dependencies [fbd3cf7]
  - @milkdown/exception@7.6.4
  - @milkdown/utils@7.6.4

## 7.6.3

### Patch Changes

- 288bbed: Release milkdown patch version.

  ## Feat
  - feat: add math in slash menu (#1686)
  - feat: 🎸 add root option for tooltip,slash,block (#1681)

  ## Fix
  - fix: remove slugify for performance consideration (#1680)
  - fix: react and vue destroy when using crepe (#1679)
  - fix: allow running in insecure context (#1666)

  ## Chore
  - chore: Lock file maintenance (#1685)
  - chore: bump up pnpm to v10.4.1 (#1684)
  - chore: bump up all non-major dependencies to v20.4.4 (#1678)
  - chore: bump up pnpm to v10.4.0 (#1677)
  - chore: bump up all non-major dependencies to v20.4.3 (#1672)
  - chore: update readme
  - chore: use short nanoid (#1668)
  - chore: bump up pnpm to v10.3.0 (#1663)
  - chore: Lock file maintenance (#1661)
  - chore: bump up all non-major dependencies (#1660)
  - chore: bump up pnpm/action-setup action to v4.1.0 (#1659)
  - chore: bump up all non-major dependencies (#1658)
  - chore: bump up vitest version to v3.0.5 [SECURITY] (#1656)
  - chore: bump up pnpm to v10 (#1654)
  - chore: bump up pnpm to v9.15.5 (#1652)
  - chore: Lock file maintenance (#1653)

- Updated dependencies [288bbed]
  - @milkdown/exception@7.6.3
  - @milkdown/utils@7.6.3

## 7.6.2

### Patch Changes

- 061f740: Release milkdown patch version.

  ## Feat
  - feat: make integrations accept crepe editor (#1649)
  - feat: add crepe ctx to make users can access crepe from editor (#1648)

  ## Fix
  - fix: 🐛 incompatibility between Promise.resolve and angular change detection mechanism (#1647)
  - fix: 🐛 remark transform error when no code block lang (#1642)

  ## Chore
  - chore: bump up tailwindcss version to v4 (#1638)
  - chore: bump up all non-major dependencies to v20.4.0 (#1646)
  - chore: Lock file maintenance (#1645)
  - chore: bump up all non-major dependencies to v20.3.3 (#1641)
  - chore: bump up vite version to v6.0.9 [SECURITY] (#1636)
  - chore: bump up shiki version to v2 (#1634)
  - chore: Lock file maintenance (#1633)
  - chore: bump up all non-major dependencies to v20.3.2 (#1632)
  - chore: bump up katex version to v0.16.21 [SECURITY] (#1631)

- Updated dependencies [061f740]
  - @milkdown/exception@7.6.2
  - @milkdown/utils@7.6.2

## 7.6.1

### Patch Changes

- @milkdown/exception@7.6.1
- @milkdown/utils@7.6.1

## 7.6.0

### Minor Changes

- 9421082: Minor version release for milkdown.

  ## Feat
  - feat: 🎸 add `on` api for crepe (#1622)
  - feat: add markdown inspector in storybook (#1619)
  - feat: add latex feature for crepe (#1613)

  ## Chore
  - chore: use kit in integrations (#1626)
  - chore: bump prosemirror versions (#1621)
  - chore: remove math plugin since we provides latex in crepe (#1617)
  - chore: remove husky install since it's deprecated (#1616)

### Patch Changes

- Updated dependencies [9421082]
  - @milkdown/exception@7.6.0
  - @milkdown/utils@7.6.0

## 7.5.9

### Patch Changes

- a3dde0c: Enable image proxy.
- Updated dependencies [a3dde0c]
  - @milkdown/exception@7.5.9
  - @milkdown/utils@7.5.9

## 7.5.8

### Patch Changes

- db4ec60: Bug fixes and api improvements.

  # Crepe
  - Add image proxy config.
  - Fix link preview text not properly truncated.
  - Fix list item unstable selection.
  - Fix button types.
  - Reset index when slash menu out of bound.

  # Core
  - Prevent duplicate ids in the editor.
  - Allow options to floating ui.
  - Add undoable input rules.

- Updated dependencies [db4ec60]
  - @milkdown/exception@7.5.8
  - @milkdown/utils@7.5.8

## 7.5.0

### Minor Changes

- be28e7b: All in one kit package and crepe config.
  - Add all-in-one kit package.
  - Add crepe config for:
    - Widgets texts
    - Icons
  - Add new frame theme for crepe.
  - Add new table component.
  - Add GFM support for crepe.

### Patch Changes

- Updated dependencies [be28e7b]
  - @milkdown/exception@7.5.0
  - @milkdown/utils@7.5.0

## 7.4.0

### Minor Changes

- 849669b: ## Headless components and Crepe polish

  ### Feature

  #### Migrate from tippy to floating ui
  - feat: replace tippy with floating ui in plugin block in https://github.com/Milkdown/milkdown/pull/1356
  - feat: migrate tippy to floating ui in plugin slash in https://github.com/Milkdown/milkdown/pull/1375
  - feat: add offset for floating ui in https://github.com/Milkdown/milkdown/pull/1384
  - feat: migrate to floating ui in plugin tooltip in https://github.com/Milkdown/milkdown/pull/1373

  #### Components Improvements
  - feat: optimize code block behavior in https://github.com/Milkdown/milkdown/pull/1388
  - fix: image caption bug in https://github.com/Milkdown/milkdown/pull/1382
  - fix: list item block should respect readonly mode in https://github.com/Milkdown/milkdown/pull/1339
  - feat: remove styles in components in https://github.com/Milkdown/milkdown/pull/1346
  - feat: optimize block handle in https://github.com/Milkdown/milkdown/pull/1355
  - fix: slash menu scroll behavior in https://github.com/Milkdown/milkdown/pull/1386

  #### Crepe Improvements
  - feat: add better readonly support for crepe in https://github.com/Milkdown/milkdown/pull/1322
  - feat: add components in storybook in https://github.com/Milkdown/milkdown/pull/1323
  - fix: crepe destroy throw an error in https://github.com/Milkdown/milkdown/pull/1305
  - fix: improve styles for crepe in https://github.com/Milkdown/milkdown/pull/1306
  - feat: optimize ui for crepe theme in https://github.com/Milkdown/milkdown/pull/1383
  - feat: polish crepe image component ui in https://github.com/Milkdown/milkdown/pull/1385
  - feat: better drop cursor for crepe in https://github.com/Milkdown/milkdown/pull/1378
  - feat: migrate crepe theme to pure css in https://github.com/Milkdown/milkdown/pull/1358

  #### Misc
  - docs: update default config reference by @emmanuel-ferdman in https://github.com/Milkdown/milkdown/pull/1320
  - chore: remove copyright in https://github.com/Milkdown/milkdown/pull/1321
  - test: add list item block in stories in https://github.com/Milkdown/milkdown/pull/1338
  - chore: add inline image block in storybook in https://github.com/Milkdown/milkdown/pull/1340
  - chore: add link tooltip in storybook in https://github.com/Milkdown/milkdown/pull/1341
  - chore: add listener plugin in storybook in https://github.com/Milkdown/milkdown/pull/1342
  - fix: image block style offset in storybook in https://github.com/Milkdown/milkdown/pull/1345
  - chore: 🤖 adjust script names in https://github.com/Milkdown/milkdown/pull/1348
  - chore: adjust e2e folder in https://github.com/Milkdown/milkdown/pull/1354
  - chore: adjust folders in https://github.com/Milkdown/milkdown/pull/1357
  - chore: improve styles in story book in https://github.com/Milkdown/milkdown/pull/1359
  - fix: ordered list paste becomes unordered list in https://github.com/Milkdown/milkdown/pull/1368
  - feat: optimize storybook in https://github.com/Milkdown/milkdown/pull/1369
  - ci: use core pack in https://github.com/Milkdown/milkdown/pull/1387

### Patch Changes

- Updated dependencies [849669b]
  - @milkdown/exception@7.4.0
  - @milkdown/utils@7.4.0

## 7.3.6

### Patch Changes

- 151b789: Bug fix
- Updated dependencies [151b789]
  - @milkdown/exception@7.3.6
  - @milkdown/utils@7.3.6

## 7.3.5

### Patch Changes

- c2a5bcb: Resolve the tippy warning
- Updated dependencies [c2a5bcb]
  - @milkdown/exception@7.3.5
  - @milkdown/utils@7.3.5

## 7.3.4

### Patch Changes

- 2bca917: Fix some bugs and prepare for crepe editor.
- Updated dependencies [2bca917]
  - @milkdown/exception@7.3.4
  - @milkdown/utils@7.3.4

## 7.3.3

### Patch Changes

- 2770d92: Add inline image component and link tooltip component
- Updated dependencies [2770d92]
  - @milkdown/exception@7.3.3
  - @milkdown/utils@7.3.3

## 7.3.2

### Patch Changes

- 5c4a7571: Fix package issues
- Updated dependencies [5c4a7571]
  - @milkdown/exception@7.3.2
  - @milkdown/utils@7.3.2

## 7.3.1

### Patch Changes

- f199e63f: Add code block and list item block in components
- Updated dependencies [f199e63f]
  - @milkdown/exception@7.3.1
  - @milkdown/utils@7.3.1

## 7.3.0

### Minor Changes

- 971ff4c0: Improvement features and bug fix.

  Add support for remark plugin config. (#1085)

  Add support for escape character in inline sync plugin. (#1094)

  Fix missing type error in theme nord. (#1095)

### Patch Changes

- Updated dependencies [971ff4c0]
  - @milkdown/exception@7.3.0
  - @milkdown/utils@7.3.0

## 7.2.4

### Patch Changes

- 37b2f22a: Bug fix.

  Expose trigger key for slash plugin. (#1018)

  Fix heading commands for h4-h6. (#1033)

  Rollback to toggle mark command. (#1035)

  Fix the issue that commands not work for multi editor instances. (#1038)

  Fix the issue that marks won't be extends when pasting pure text from HTML. (#1040)

  Bump prosemirror versions. (#1041)

- Updated dependencies [37b2f22a]
  - @milkdown/exception@7.2.4
  - @milkdown/utils@7.2.4

## 7.2.3

### Patch Changes

- 84fce58e: Optimize the behavior of inline sync plugin.
- Updated dependencies [84fce58e]
  - @milkdown/exception@7.2.3
  - @milkdown/utils@7.2.3

## 7.2.2

### Patch Changes

- 01174470: Bug fixes and small improvements.

  Add gapcursor css in prose package. (3d0832e)
  Add option for `getContent` in slash provider. (6c47b3d)
  Add a command to lift first lit item. (#1003)

- Updated dependencies [01174470]
  - @milkdown/exception@7.2.2
  - @milkdown/utils@7.2.2

## 7.2.1

### Patch Changes

- df03a2cb: Bug fix

  Fix commands not working for multiple editors. #977
  Fix inline math conflicts with inline sync plugin. #983

- Updated dependencies [df03a2cb]
  - @milkdown/exception@7.2.1
  - @milkdown/utils@7.2.1

## 7.2.0

### Minor Changes

- f5e00085: Add inspector and telemetry.

### Patch Changes

- 45cd3c76: Fix circular deps in commands plugin.
- c69f3076: Rename inspection to telemetry
- 10139088: Fix incorrect system plugin store ref.
- 828cceb9: Add support for editor inspector #960
- Updated dependencies [f5e00085]
- Updated dependencies [45cd3c76]
- Updated dependencies [c69f3076]
- Updated dependencies [10139088]
- Updated dependencies [828cceb9]
  - @milkdown/exception@7.2.0
  - @milkdown/utils@7.2.0

## 7.1.2-next.3

### Patch Changes

- 10139088: Fix incorrect system plugin store ref.
- Updated dependencies [10139088]
  - @milkdown/exception@7.1.2-next.3
  - @milkdown/utils@7.1.2-next.3

## 7.1.2-next.2

### Patch Changes

- c69f3076: Rename inspection to telemetry
- Updated dependencies [c69f3076]
  - @milkdown/exception@7.1.2-next.2
  - @milkdown/utils@7.1.2-next.2

## 7.1.2-next.1

### Patch Changes

- 45cd3c76: Fix circular deps in commands plugin.
- Updated dependencies [45cd3c76]
  - @milkdown/exception@7.1.2-next.1
  - @milkdown/utils@7.1.2-next.1

## 7.1.2-next.0

### Patch Changes

- 828cceb9: Add support for editor inspector #960
- Updated dependencies [828cceb9]
  - @milkdown/core@7.1.2-next.0
  - @milkdown/ctx@7.1.2-next.0
  - @milkdown/exception@7.1.2-next.0
  - @milkdown/preset-commonmark@7.1.2-next.0
  - @milkdown/prose@7.1.2-next.0
  - @milkdown/transformer@7.1.2-next.0
  - @milkdown/utils@7.1.2-next.0

## 7.1.1

### Patch Changes

- f4aaf467: Use slugify to create id for heading nodes
  Fix inline sync plugin causes unneeded changes #924
  Upgrade typescript version to 5 #943
  Add hard break leafText #944
- Updated dependencies [f4aaf467]
  - @milkdown/exception@7.1.1
  - @milkdown/utils@7.1.1

## 7.1.0

### Minor Changes

- 4a60eae7: Add support for HTML nodes.
  Export css files from prosemirror packages.

### Patch Changes

- Updated dependencies [4a60eae7]
  - @milkdown/exception@7.1.0
  - @milkdown/utils@7.1.0

## 7.0.1

### Patch Changes

- 52dcbbe8: Bug fix.
- Updated dependencies [52dcbbe8]
  - @milkdown/exception@7.0.1
  - @milkdown/utils@7.0.1

## 7.0.0

### Major Changes

- 069d719b: Milkdown v7.
  - The editor becomes a first-class headless component.
  - Factory plugins are deprecated and replaced by composable plugins.
  - Runtime plugin toggle.
  - Universal widget plugins.
  - Better Vue and React support.
  - API documentation.

### Patch Changes

- 46010daf: Fix bugs of async composables.
- 2ad4b566: Fix some bugs for rc version.
- ff8a568b: Fix issues in nord-theme and block-plugin.
- 76bed778: Align the API of block plugin with slash and tooltip.
- fc2f4f94: Bug fix version
- cbe8b734: Upgrade prosemirror version and rename collab plugin
- Updated dependencies [46010daf]
- Updated dependencies [2ad4b566]
- Updated dependencies [ff8a568b]
- Updated dependencies [76bed778]
- Updated dependencies [fc2f4f94]
- Updated dependencies [cbe8b734]
- Updated dependencies [069d719b]
  - @milkdown/exception@7.0.0
  - @milkdown/utils@7.0.0

## 7.0.0-next.6

### Patch Changes

- cbe8b734: Upgrade prosemirror version and rename collab plugin
- Updated dependencies [cbe8b734]
  - @milkdown/exception@7.0.0-next.6
  - @milkdown/utils@7.0.0-next.6

## 7.0.0-next.5

### Patch Changes

- 76bed778: Align the API of block plugin with slash and tooltip.
- Updated dependencies [76bed778]
  - @milkdown/exception@7.0.0-next.5
  - @milkdown/utils@7.0.0-next.5

## 7.0.0-next.4

### Patch Changes

- 46010daf: Fix bugs of async composables.
- Updated dependencies [46010daf]
  - @milkdown/exception@7.0.0-next.4
  - @milkdown/utils@7.0.0-next.4

## 7.0.0-next.3

### Patch Changes

- ff8a568b: Fix issues in nord-theme and block-plugin.
- Updated dependencies [ff8a568b]
  - @milkdown/exception@7.0.0-next.3
  - @milkdown/utils@7.0.0-next.3

## 7.0.0-next.2

### Patch Changes

- fc2f4f94: Bug fix version
- Updated dependencies [fc2f4f94]
  - @milkdown/exception@7.0.0-next.2
  - @milkdown/utils@7.0.0-next.2

## 7.0.0-next.1

### Patch Changes

- 2ad4b566: Fix some bugs for rc version.
- Updated dependencies [2ad4b566]
  - @milkdown/exception@7.0.0-next.1
  - @milkdown/utils@7.0.0-next.1

## 7.0.0-next.0

### Major Changes

- 069d719b: Pre-release for milkdown v7.

### Patch Changes

- Updated dependencies [069d719b]
  - @milkdown/core@7.0.0-next.0
  - @milkdown/ctx@7.0.0-next.0
  - @milkdown/exception@7.0.0-next.0
  - @milkdown/preset-commonmark@7.0.0-next.0
  - @milkdown/prose@7.0.0-next.0
  - @milkdown/transformer@7.0.0-next.0
  - @milkdown/utils@7.0.0-next.0

## 6.5.4

### Patch Changes

- b4003d9: Fix bugs and make some small improvements.
- Updated dependencies [b4003d9]
  - @milkdown/exception@6.5.4
  - @milkdown/utils@6.5.4

## 6.5.3

### Patch Changes

- d5c337d: Ux improvements and bug fix.
- Updated dependencies [d5c337d]
  - @milkdown/exception@6.5.3
  - @milkdown/utils@6.5.3

## 6.5.2

### Patch Changes

- 3cb8683: Fix floating widget positions by @iHaPBoy
- Updated dependencies [3cb8683]
  - @milkdown/exception@6.5.2
  - @milkdown/utils@6.5.2

## 6.5.0

### Minor Changes

- 77ae1d3: Removable plugins, editor status, table inputrule and `injectSlices` factory options.

### Patch Changes

- Updated dependencies [77ae1d3]
  - @milkdown/exception@6.5.0
  - @milkdown/utils@6.5.0

## 6.4.1

### Patch Changes

- c1fd2fe2: Bug fix for android list and prism SSR.
- Updated dependencies [c1fd2fe2]
  - @milkdown/exception@6.4.1
  - @milkdown/utils@6.4.1

## 6.4.0

### Minor Changes

- cd6a6139: Inline sync plugin, vscode paste support, and new internal ctx.

### Patch Changes

- Updated dependencies [cd6a6139]
  - @milkdown/exception@6.4.0
  - @milkdown/utils@6.4.0

## 6.3.2

### Patch Changes

- 161d7104: Fix bug of plugin-menu, react strict mode and muptiple editors.
- Updated dependencies [161d7104]
  - @milkdown/exception@6.3.2
  - @milkdown/utils@6.3.2

## 6.3.1

### Patch Changes

- 8478db7a: Fix bug for memory leak, hardbreak and em to px.
- Updated dependencies [8478db7a]
  - @milkdown/exception@6.3.1
  - @milkdown/utils@6.3.1

## 6.3.0

### Minor Changes

- d3b2bd9d: https://github.com/Saul-Mirone/milkdown/milestone/4

### Patch Changes

- Updated dependencies [d3b2bd9d]
  - @milkdown/exception@6.3.0
  - @milkdown/utils@6.3.0

## 6.2.0

### Minor Changes

- 26afcdaf: New react and vue API, custom heading id, prosemirror upgrade, and async composable API.

### Patch Changes

- Updated dependencies [26afcdaf]
  - @milkdown/utils@6.2.0

## 6.1.5

### Patch Changes

- ccf70357: Fix extended factories cannot inject slices
- Updated dependencies [ccf70357]
  - @milkdown/utils@6.1.5

## 6.1.4

### Patch Changes

- d866dded: Fix bugs for clipboard plugin and i18 support
- Updated dependencies [d866dded]
  - @milkdown/utils@6.1.4

## 6.1.3

### Patch Changes

- b5bb4c3f: Fix bugs: inline nodes cursor, theme & emoji for next/nuxt, hardbreak only paragraph.
- Updated dependencies [b5bb4c3f]
  - @milkdown/utils@6.1.3

## 6.1.2

### Patch Changes

- 2c651a96: Fix bugs for collab editing and theme.
- Updated dependencies [2c651a96]
  - @milkdown/utils@6.1.2

## 6.1.1

### Patch Changes

- 1b52931a: Fix input chip bug
- Updated dependencies [1b52931a]
  - @milkdown/utils@6.1.1

## 6.1.0

### Minor Changes

- 1daf87dd: Improve support for collaborative editing.

### Patch Changes

- Updated dependencies [1daf87dd]
  - @milkdown/utils@6.1.0

## 6.0.2

### Patch Changes

- e956c5e3: Fix bugs for collaboration mode
- Updated dependencies [e956c5e3]
  - @milkdown/utils@6.0.2

## 6.0.1

### Patch Changes

- 08a442de: Fix peer dependency error
- Updated dependencies [08a442de]
  - @milkdown/utils@6.0.1

## 6.0.0

### Major Changes

- 00dcdee9: Release milkdown@6
- 4c2846d5: Release milkdown@v6 next.

### Patch Changes

- e27e7e62: Improve UX and API.
- Updated dependencies [e27e7e62]
- Updated dependencies [00dcdee9]
- Updated dependencies [4c2846d5]
  - @milkdown/utils@6.0.0

## 6.0.0-next.1

### Patch Changes

- e27e7e62: Improve UX and API.
- Updated dependencies [e27e7e62]
  - @milkdown/utils@6.0.0-next.1

## 6.0.0-next.0

### Major Changes

- 4c2846d5: Release milkdown@v6 next.

### Patch Changes

- Updated dependencies [4c2846d5]
  - @milkdown/core@6.0.0-next.0
  - @milkdown/preset-commonmark@6.0.0-next.0
  - @milkdown/prose@6.0.0-next.0
  - @milkdown/utils@6.0.0-next.0

## 5.5.0

### Minor Changes

- d79264e6: Prism plugin now can be configured. And bug fixes with UX optimization.

### Patch Changes

- Updated dependencies [d79264e6]
  - @milkdown/utils@5.5.0

## 5.4.1

### Patch Changes

- 1a882652: Quick fix for new dep orgnization
- Updated dependencies [1a882652]
  - @milkdown/utils@5.4.1

## 5.4.0

### Minor Changes

- 6eef6cd1: Bug fixes, UX improvements and dependency optimization.

### Patch Changes

- Updated dependencies [6eef6cd1]
  - @milkdown/utils@5.4.0

## 5.3.5

### Patch Changes

- d28d71c1: Bug fixes and ux improvements
- Updated dependencies [d28d71c1]
  - @milkdown/core@5.3.5
  - @milkdown/design-system@5.3.5
  - @milkdown/preset-commonmark@5.3.5
  - @milkdown/prose@5.3.5
  - @milkdown/utils@5.3.5

## 5.3.4

### Patch Changes

- 1e8cce33: Image load status improvement and support for heading id
- Updated dependencies [1e8cce33]
  - @milkdown/core@5.3.4
  - @milkdown/design-system@5.3.4
  - @milkdown/preset-commonmark@5.3.4
  - @milkdown/prose@5.3.4
  - @milkdown/utils@5.3.4

## 5.3.3

### Patch Changes

- f7609d48: Bug fix and ux improvements
- Updated dependencies [f7609d48]
  - @milkdown/core@5.3.3
  - @milkdown/design-system@5.3.3
  - @milkdown/preset-commonmark@5.3.3
  - @milkdown/prose@5.3.3
  - @milkdown/utils@5.3.3

## 5.3.2

### Patch Changes

- d62a6011: Bug fixes and new listener API
- Updated dependencies [d62a6011]
  - @milkdown/core@5.3.2
  - @milkdown/design-system@5.3.2
  - @milkdown/preset-commonmark@5.3.2
  - @milkdown/prose@5.3.2
  - @milkdown/utils@5.3.2

## 5.3.1

### Patch Changes

- 0f32decd: Bug fixe and ux improvement
- Updated dependencies [0f32decd]
  - @milkdown/plugin-table@5.3.1
  - @milkdown/preset-commonmark@5.3.1
  - @milkdown/utils@5.3.1

## 5.3.0

### Minor Changes

- ed679a03: Optimize vue and react renderer.

### Patch Changes

- Updated dependencies [ed679a03]
  - @milkdown/plugin-table@5.3.0
  - @milkdown/preset-commonmark@5.3.0
  - @milkdown/utils@5.3.0

## 5.2.1

### Patch Changes

- eb74e3b5: Add es and cjs bundle, fix bugs and improve ux
- Updated dependencies [eb74e3b5]
  - @milkdown/plugin-table@5.2.1
  - @milkdown/preset-commonmark@5.2.1
  - @milkdown/utils@5.2.1

## 5.2.0

### Minor Changes

- 42055660: Add menu plugin and lots of optimize.

### Patch Changes

- Updated dependencies [42055660]
  - @milkdown/plugin-table@5.2.0
  - @milkdown/preset-commonmark@5.2.0
  - @milkdown/utils@5.2.0

## 5.1.2

### Patch Changes

- b25da66e: Fix add mark issue for hr
- Updated dependencies [b25da66e]
  - @milkdown/plugin-table@5.1.2
  - @milkdown/preset-commonmark@5.1.2
  - @milkdown/utils@5.1.2

## 5.1.1

### Patch Changes

- e7c701a1: Fix view configuration.
- Updated dependencies [e7c701a1]
  - @milkdown/plugin-table@5.1.1
  - @milkdown/preset-commonmark@5.1.1
  - @milkdown/utils@5.1.1

## 5.1.0

### Minor Changes

- 9519c4c4: Add composable plugins API.

### Patch Changes

- Updated dependencies [9519c4c4]
  - @milkdown/plugin-table@5.1.0
  - @milkdown/preset-commonmark@5.1.0
  - @milkdown/utils@5.1.0

## 5.0.1

### Patch Changes

- 1538bd4a: Fix bugs
- Updated dependencies [1538bd4a]
  - @milkdown/plugin-table@5.0.1
  - @milkdown/preset-commonmark@5.0.1
  - @milkdown/utils@5.0.1

## 5.0.0

### Major Changes

- 35e76858: Refactor the plugin system

### Patch Changes

- Updated dependencies [35e76858]
  - @milkdown/plugin-table@5.0.0
  - @milkdown/preset-commonmark@5.0.0
  - @milkdown/utils@5.0.0

## 4.14.2

### Patch Changes

- 29861bee: Upgrade remark version
- Updated dependencies [29861bee]
  - @milkdown/plugin-table@4.14.2
  - @milkdown/preset-commonmark@4.14.2
  - @milkdown/utils@4.14.2

## 4.14.1

### Patch Changes

- b2618f24: Rollback heading slug feature.
- Updated dependencies [b2618f24]
  - @milkdown/plugin-table@4.14.1
  - @milkdown/preset-commonmark@4.14.1
  - @milkdown/utils@4.14.1

## 4.14.0

### Minor Changes

- e942946d: Add prose and ctx package, improve UX and fix bugs.

### Patch Changes

- Updated dependencies [e942946d]
  - @milkdown/plugin-table@4.14.0
  - @milkdown/preset-commonmark@4.14.0
  - @milkdown/utils@4.14.0

## 4.13.3

### Patch Changes

- db2e3e59: Add indent plugin and upload plugin
- Updated dependencies [db2e3e59]
  - @milkdown/plugin-table@4.13.3
  - @milkdown/preset-commonmark@4.13.3
  - @milkdown/utils@4.13.3

## 4.13.2

### Patch Changes

- 5d6ec991: Fix image command bug
- Updated dependencies [5d6ec991]
  - @milkdown/plugin-table@4.13.2
  - @milkdown/preset-commonmark@4.13.2
  - @milkdown/utils@4.13.2

## 4.13.1

### Patch Changes

- bd5925e3: Fix sourcemap missing files issue
- Updated dependencies [bd5925e3]
  - @milkdown/plugin-table@4.13.1
  - @milkdown/preset-commonmark@4.13.1
  - @milkdown/utils@4.13.1

## 4.13.0

### Minor Changes

- 2d339e90: UX and binding optimize

### Patch Changes

- Updated dependencies [2d339e90]
  - @milkdown/plugin-table@4.13.0
  - @milkdown/preset-commonmark@4.13.0
  - @milkdown/utils@4.13.0

## 4.12.0

### Minor Changes

- 4207ca0e: Support diagram plugin.

### Patch Changes

- Updated dependencies [4207ca0e]
  - @milkdown/plugin-table@4.12.0
  - @milkdown/preset-commonmark@4.12.0
  - @milkdown/utils@4.12.0

## 4.11.2

### Patch Changes

- dfe441db: Add config for slash, tooltip and image
- Updated dependencies [dfe441db]
  - @milkdown/plugin-table@4.11.2
  - @milkdown/preset-commonmark@4.11.2
  - @milkdown/utils@4.11.2

## 4.11.1

### Patch Changes

- fca77942: Export theme module
- Updated dependencies [fca77942]
  - @milkdown/plugin-table@4.11.1
  - @milkdown/preset-commonmark@4.11.1
  - @milkdown/utils@4.11.1

## 4.11.0

### Minor Changes

- 80a0c815: Add slots in design system and headless mode for all plugins.

### Patch Changes

- Updated dependencies [80a0c815]
  - @milkdown/plugin-table@4.11.0
  - @milkdown/preset-commonmark@4.11.0
  - @milkdown/utils@4.11.0

## 4.10.5

### Patch Changes

- 8e2d440: rgba color fix
- Updated dependencies [8e2d440]
  - @milkdown/plugin-table@4.10.5
  - @milkdown/preset-commonmark@4.10.5
  - @milkdown/utils@4.10.5

## 4.10.4

### Patch Changes

- 3b5bbdf: Add rgb and rgba support for theme
- Updated dependencies [3b5bbdf]
  - @milkdown/plugin-table@4.10.4
  - @milkdown/preset-commonmark@4.10.4
  - @milkdown/utils@4.10.4

## 4.10.3

### Patch Changes

- 3903547: Add HTML filter plugin
- Updated dependencies [3903547]
  - @milkdown/plugin-table@4.10.3
  - @milkdown/preset-commonmark@4.10.3
  - @milkdown/utils@4.10.3

## 4.10.2

### Patch Changes

- 447044b: Fix list issue in gfm
- Updated dependencies [447044b]
  - @milkdown/plugin-table@4.10.2
  - @milkdown/preset-commonmark@4.10.2
  - @milkdown/utils@4.10.2

## 4.10.1

### Patch Changes

- 61d847d: Add side effect marker
- Updated dependencies [61d847d]
  - @milkdown/plugin-table@4.10.1
  - @milkdown/preset-commonmark@4.10.1
  - @milkdown/utils@4.10.1

## 4.10.0

### Minor Changes

- 5868165: Add design system for write theme easily.

### Patch Changes

- Updated dependencies [5868165]
  - @milkdown/plugin-table@4.10.0
  - @milkdown/preset-commonmark@4.10.0
  - @milkdown/utils@4.10.0

## 4.9.6

### Patch Changes

- f4a9bb1: Fix circular deps for preset-gfm
- Updated dependencies [f4a9bb1]
  - @milkdown/plugin-table@4.9.6
  - @milkdown/preset-commonmark@4.9.6
  - @milkdown/utils@4.9.6

## 4.9.5

### Patch Changes

- 22d5c36: UI optimize and bug fix.
- Updated dependencies [22d5c36]
  - @milkdown/plugin-table@4.9.5
  - @milkdown/preset-commonmark@4.9.5
  - @milkdown/utils@4.9.5

## 4.9.4

### Patch Changes

- abd6ed9: Add license and fix bugs.
- Updated dependencies [abd6ed9]
  - @milkdown/plugin-table@4.9.4
  - @milkdown/preset-commonmark@4.9.4
  - @milkdown/utils@4.9.4

## 4.9.3

### Patch Changes

- 566d83f: Release to github release packages.
- Updated dependencies [566d83f]
  - @milkdown/plugin-table@4.9.3
  - @milkdown/preset-commonmark@4.9.3
  - @milkdown/utils@4.9.3

## 4.9.2

### Patch Changes

- 7c84b8e: Release for github
- Updated dependencies [7c84b8e]
  - @milkdown/plugin-table@4.9.2
  - @milkdown/preset-commonmark@4.9.2
  - @milkdown/utils@4.9.2

## 4.9.1

### Patch Changes

- 59065b6: Fix ci issues
- Updated dependencies [59065b6]
  - @milkdown/plugin-table@4.9.1
  - @milkdown/preset-commonmark@4.9.1
  - @milkdown/utils@4.9.1

## 4.9.0

### Minor Changes

- cbce961: Add command manager.

### Patch Changes

- Updated dependencies [cbce961]
  - @milkdown/plugin-table@4.9.0
  - @milkdown/preset-commonmark@4.9.0
  - @milkdown/utils@4.9.0

## 4.8.2

### Patch Changes

- 83ad3c9: Make performance and ux improvements.
- Updated dependencies [83ad3c9]
  - @milkdown/plugin-table@4.8.2
  - @milkdown/preset-commonmark@4.8.2
  - @milkdown/utils@4.8.2

## 4.8.1

### Patch Changes

- 6d801db: Refactor for small improvements.
- Updated dependencies [6d801db]
  - @milkdown/plugin-table@4.8.1
  - @milkdown/preset-commonmark@4.8.1
  - @milkdown/utils@4.8.1

## 4.8.0

### Minor Changes

- 501ad84: Add emoji plugin

### Patch Changes

- Updated dependencies [501ad84]
  - @milkdown/plugin-table@4.8.0
  - @milkdown/preset-commonmark@4.8.0
  - @milkdown/utils@4.8.0

## 4.7.1

### Patch Changes

- 7ab83ca: Fix dep list.
- Updated dependencies [7ab83ca]
  - @milkdown/plugin-table@4.7.1
  - @milkdown/preset-commonmark@4.7.1
  - @milkdown/utils@4.7.1

## 4.7.0

### Minor Changes

- 804cbb5: Add support for clipboard and collaborative abilities.

### Patch Changes

- Updated dependencies [804cbb5]
  - @milkdown/plugin-table@4.7.0
  - @milkdown/preset-commonmark@4.7.0
  - @milkdown/utils@4.7.0

## 4.6.9

### Patch Changes

- 483093c: Fix serializer issue of inline code.
- Updated dependencies [483093c]
  - @milkdown/plugin-table@4.6.9
  - @milkdown/preset-commonmark@4.6.9
  - @milkdown/utils@4.6.9

## 4.6.8

### Patch Changes

- c6e6b5a: Fix some issues and improve the binding packages.
- Updated dependencies [c6e6b5a]
  - @milkdown/plugin-table@4.6.8
  - @milkdown/preset-commonmark@4.6.8
  - @milkdown/utils@4.6.8

## 4.6.7

### Patch Changes

- c0a50be: Bug fix for CRA.
- Updated dependencies [c0a50be]
  - @milkdown/plugin-table@4.6.7
  - @milkdown/preset-commonmark@4.6.7
  - @milkdown/utils@4.6.7

## 4.6.6

### Patch Changes

- 361c760: Fix style issues.
- Updated dependencies [361c760]
  - @milkdown/plugin-table@4.6.6
  - @milkdown/preset-commonmark@4.6.6
  - @milkdown/utils@4.6.6

## 4.6.5

### Patch Changes

- 58158e3: Add cursor package and fix config bug.
- Updated dependencies [58158e3]
  - @milkdown/plugin-table@4.6.5
  - @milkdown/preset-commonmark@4.6.5
  - @milkdown/utils@4.6.5

## 4.6.4

### Patch Changes

- 2fec317: Fix some issues.
- Updated dependencies [2fec317]
  - @milkdown/plugin-table@4.6.4
  - @milkdown/preset-commonmark@4.6.4
  - @milkdown/utils@4.6.4

## 4.6.3

### Patch Changes

- 8f0ce59: Extract listener plugin.
- Updated dependencies [8f0ce59]
  - @milkdown/plugin-table@4.6.3
  - @milkdown/preset-commonmark@4.6.3
  - @milkdown/utils@4.6.3

## 4.6.2

### Patch Changes

- bf809ed: Fix for singleton and vite.
- Updated dependencies [bf809ed]
  - @milkdown/plugin-table@4.6.2
  - @milkdown/preset-commonmark@4.6.2
  - @milkdown/utils@4.6.2

## 4.6.1

### Patch Changes

- 01477a8: Update versions of dependencies and solve conflicts.
- Updated dependencies [01477a8]
  - @milkdown/plugin-table@4.6.1
  - @milkdown/preset-commonmark@4.6.1
  - @milkdown/utils@4.6.1

## 4.6.0

### Minor Changes

- e1fbf79: Refactor the plugin system to functional plugin for better extension ability.

### Patch Changes

- Updated dependencies [e1fbf79]
  - @milkdown/plugin-table@4.6.0
  - @milkdown/preset-commonmark@4.6.0
  - @milkdown/utils@4.6.0
