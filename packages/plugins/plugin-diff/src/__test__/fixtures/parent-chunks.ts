/// The pairs of a review with no frontmatter plugin, and the chunks
/// that the parent commit (`c7eed2abc`, with the chunks of `c9f7fb21f`)
/// gave at the start, as `fromA-toA/fromB-toB`.
///
/// How it was made: `makeCase(seed, { gfm: true, frontmatter: false })`
/// gave a pair for each seed from 1 to 1500. A run on the parent commit
/// reviewed each pair in each mode of `MODES`, with the chunk commands.
/// A pair was kept only when each run was right: at each step each
/// pending chunk applied on its own, changed the doc, put its content as
/// it is with the same parent nodes at its start as in the target, and
/// added no filler block;
/// each command returned `true`; the count of chunks became smaller at
/// each step; and the runs that accept all ended at the target, the
/// run that rejects all at the original. This file has the first 24 of
/// these pairs that have two chunks or more.
///
/// For such a pair each change applies on its own, so each unit is one
/// change, and the units are the chunks of the parent commit.
export const PARENT_CHUNKS: ReadonlyArray<
  [original: string, target: string, chunks: string]
> = [
  [
    'Beta *em* text\n\n1. first\n2. second\n\n## Sub heading\n\n1. first\n2. second\n',
    'Beta *em* text\n\nBeta *em* text\n\n***\n\n1. first\n2. second\n',
    '14-35/14-14 35-48/14-14 48-48/14-28 48-48/28-29',
  ],
  [
    '***\n',
    '---\ntitle: b\ntags: [x, y]\n---\n\n# Title\n\n***\n\n| a | b |\n| - | - |\n| 1 | 2 |\n',
    '1-1/1-24 1-1/24-31 1-1/31-32 1-1/32-58',
  ],
  [
    '---\ntitle: a\n---\n\n***\n\n- one\n  - nested a\n  - nested b\n\n- one\n- two\n\n- one\n- three\n\nGamma\n',
    '***\n\n- one\n  - nested a\n  - nested b\n\n- # one\n- three\n\nGamma\n',
    '1-11/1-1 11-12/1-1 48-51/37-37 52-52/38-43 53-60/44-44 60-67/44-44',
  ],
  [
    '---\n---\n\n```\nplain\n```\n',
    '---\ntitle: b\ntags: [x, y]\n---\n\n```\nplain\n```\n\nAlpha text\n',
    '1-2/1-1 2-2/1-24 9-9/31-43',
  ],
  [
    '***\n\n```\nplain\n```\n\n- one\n- three\n\n- one\n- three\n\nBeta *em* text\n',
    '---\ntitle: a\n---\n\n***\n\nAlpha text\n\n```\nplain\n```\n\n- one\n- three\n\n- onez\n- three\n',
    '1-1/1-11 1-1/11-12 1-1/12-24 30-30/53-54 42-56/66-66',
  ],
  [
    '---\ntitle: a\n---\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nAlpha text\n\n# Title\n',
    '---\n---\n\n# Title\n\nAlpha text\n\nDelta **bold** end\n\n# Titlez\n',
    '1-11/1-1 11-37/1-1 37-49/1-1 49-49/1-2 56-56/9-21 56-56/21-37 56-56/37-45',
  ],
  [
    '---\ntitle: b\ntags: [x, y]\n---\n\n- one\n- two\n\nBeta *em* text\n\n- one\n- three\n',
    '---\ntitle: a\n---\n\n- one\n- two\n\n- one\n- two\n\nBeta *em* text\n',
    '9-23/9-10 24-25/11-26 54-72/55-55',
  ],
  [
    '---\ntitle: b\ntags: [x, y]\n---\n\n- one\n- three\n\nBeta *em* text\n\n***\n',
    '---\ntitle: a\n---\n\n- one\n- two\n\n- one\n- three\n\nBeta *em* text\n\n***\n',
    '9-23/9-10 24-25/11-26',
  ],
  [
    '- [ ] todo item\n- [x] done item\n',
    '---\ntitle: a\n---\n\n- [ ] todo item\n- [x] done item\n',
    '0-0/0-1 0-0/1-11',
  ],
  [
    '---\ntitle: b\ntags: [x, y]\n---\n\nBeta *em* text\n\n```\nplain\n```\n\n- [ ] todo item\n- [x] done item\n',
    '---\ntitle: a\n---\n\n- [ ] todo item\n- [x] done item\n\nBeta *em* text\n\n```\nplainz\n```\n\n## Sub heading\n',
    '9-23/9-10 24-38/11-11 38-45/11-11 73-73/39-53 73-73/53-61 73-73/61-74',
  ],
  [
    '---\ntitle: a\n---\n\n```js\nconst a = 1\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nDelta **bold** end\n',
    '---\n---\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nDelta **boldz** end\n',
    '1-11/1-1 11-24/1-1 24-24/1-2 61-61/39-40',
  ],
  [
    '---\ntitle: b\ntags: [x, y]\n---\n\n- one\n- two\n\n- one\n  - nested a\n  - nested b\n',
    '---\n---\n\n- onez\n- two\n\n- one\n  - nested a\n  - nested b\n',
    '1-24/1-1 24-73/1-1 73-73/1-2 73-73/2-52',
  ],
  [
    'Beta *em* text\n\nBeta *em* text\n',
    '---\n---\n\n```js\nconst a = 1\n```\n\nBeta *em* text\n',
    '0-14/0-0 14-14/0-1 14-14/1-2 14-14/2-15',
  ],
  [
    '---\ntitle: a\n---\n\nDelta **bold** end\n\nDelta **bold** end\n\nBeta *em* text\n\n- one\n  - nested a\n  - nested b\n',
    '---\n---\n\n```js\nconst a = 1\n```\n\nDelta **bold** end\n\nDelta **bold** end\n\nBeta *em* text\n\n> a quote\n\n- onez\n  - nested a\n  - nested b\n',
    '1-11/1-1 11-11/1-2 11-11/2-15 57-92/61-61 92-92/61-72 92-92/72-108',
  ],
  [
    '---\n---\n\n## Sub heading\n\n- one\n  - nested a\n  - nested b\n',
    '---\n---\n\n## Sub headingz\n\nDelta **bold** end\n',
    '14-14/14-15 15-50/16-16 50-50/16-32',
  ],
  [
    '- [ ] todo item\n- [x] done item\n\n```js\nconst a = 1\n```\n\nGamma\n\n## Sub heading\n\n- one\n- three\n',
    '---\ntitle: b\ntags: [x, y]\n---\n\n- [ ] todo item\n- [x] done item\n\n```js\nconst a = 1\n```\n\nGammaz\n\n## Sub heading\n\n- one\n- three\n',
    '0-0/0-1 0-0/1-24 47-47/71-72',
  ],
  [
    '- one\n  - nested a\n  - nested b\n\n# Title\n\n```\nplain\n```\n\n- [ ] todo item\n- [x] done item\n',
    '```\nplain\n```\n\n- [ ] todo item\n- [x] done item\n',
    '0-35/0-0 35-42/0-0',
  ],
  [
    '---\n---\n\n```js\nconst a = 1\n```\n\nGamma\n\nGamma\n\n- one\n- three\n',
    '---\n---\n\n```js\nconstz a = 1\n```\n\nGamma\n\n## Sub heading\n\nGamma\n\n- one\n- three\n\n> a quote\n',
    '8-8/8-9 22-22/23-36 47-47/61-72',
  ],
  [
    '---\ntitle: a\n---\n\nGamma\n\n- one\n- two\n',
    'Gamma\n\n- one\n- two\n',
    '0-1/0-0 1-11/0-0',
  ],
  [
    '```js\nconst a = 1\n```\n\n# Title\n\n- one\n- three\n\nDelta **bold** end\n\n## Sub heading\n',
    'Delta **bold** end\n\n- [ ] todo item\n- [x] done item\n\n- onez\n- three\n\n```js\nconst a = 1\n```\n',
    '0-13/0-0 13-20/0-0 20-38/0-0 54-67/16-16 67-67/16-61 67-67/61-74',
  ],
  [
    '---\n---\n\n> a quote\n\n- [ ] todo item\n- [x] done item\n',
    '- [ ] todo item\n- [x] done item\n',
    '0-1/0-0 1-2/0-0 2-13/0-0',
  ],
  [
    '1. first\n2. second\n\n# Title\n\n- one\n- three\n\n```\nplain\n```\n',
    '---\ntitle: b\ntags: [x, y]\n---\n\n1. first\n2. second\n\nDelta **bold** end\n\n- one\n- three\n',
    '0-0/0-1 0-0/1-24 21-28/45-45 28-28/45-61 46-53/79-79',
  ],
  [
    '---\ntitle: b\ntags: [x, y]\n---\n\n> a quote\n\n- one\n- two\n\nGamma\n\n- one\n- two\n',
    '---\n---\n\n> a quote\n\n- ```\n  code\n  ```\n- two\n\nGammaz\n\n- one\n- two\n',
    '1-24/1-1 24-24/1-2 38-41/16-16 42-42/17-23 57-57/38-39',
  ],
  [
    'Gamma\n\nAlpha text\n\n```\nplain\n```\n\n> a quote\n\n- [ ] todo item\n- [x] done item\n',
    'Gamma\n\nAlphaz text\n\n```\nplain\n```\n\n## Sub heading\n\n> a quote\n\n> # Quote head\n>\n> quote body\n\n- [ ] todo item\n- [x] done item\n\nDelta **bold** end\n',
    '13-13/13-14 26-26/27-40 37-37/51-77 65-65/105-121',
  ],
]
