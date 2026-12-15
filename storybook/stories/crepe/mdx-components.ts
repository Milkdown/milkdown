import type {
  MdxComponentSpec,
  MdxPropValue,
} from '@milkdown/crepe/feature/mdx'

type Props = Record<string, MdxPropValue>

const SVG = 'http://www.w3.org/2000/svg'

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string
) {
  const dom = document.createElement(tag)
  dom.className = className
  if (text != null) dom.textContent = text
  return dom
}

function svg(tag: string, attrs: Record<string, string | number>) {
  const dom = document.createElementNS(SVG, tag)
  for (const [name, value] of Object.entries(attrs))
    dom.setAttribute(name, String(value))
  return dom
}

function icon(path: string, className: string) {
  const dom = svg('svg', { viewBox: '0 0 24 24', class: className })
  dom.setAttribute('aria-hidden', 'true')
  dom.append(svg('path', { d: path }))
  return dom
}

// A prop as text. The source of an expression is its text.
const textOf = (value: MdxPropValue | undefined, fallback: string) =>
  typeof value === 'string'
    ? value
    : typeof value === 'object'
      ? value.expression
      : fallback

// The editor runs no code of the document, so the numbers are read from
// the source of the expression.
function numbersOf(value: MdxPropValue | undefined) {
  const source = typeof value === 'boolean' ? '' : textOf(value, '')
  return (source.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
}

const calloutIcons: Record<string, string> = {
  info: 'M11 7h2v2h-2zm0 4h2v6h-2zm1-9C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z',
  success:
    'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z',
  warning: 'M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z',
}

const Callout: MdxComponentSpec = {
  content: 'block',
  label: 'Callout',
  description: 'A box that stands out from the text.',
  props: {
    type: {
      type: 'enum',
      options: ['info', 'success', 'warning'],
      default: 'info',
    },
  },
  render: ({ props }) => {
    const dom = el('div', 'story-callout')
    const mark = el('div', 'story-callout-icon')
    mark.contentEditable = 'false'
    const contentDOM = el('div', 'story-callout-content')
    dom.append(mark, contentDOM)
    const update = (next: Props) => {
      const type = textOf(next.type, 'info')
      const known = Object.hasOwn(calloutIcons, type) ? type : 'info'
      dom.dataset.tone = known
      mark.replaceChildren(icon(calloutIcons[known]!, 'story-icon'))
    }
    update(props)
    return { dom, contentDOM, update }
  },
}

const chartSize = { width: 480, height: 200, left: 36, right: 12, top: 12 }
const sampleData = [12, 19, 8, 24, 16, 28, 21]

function drawChart(kind: string, values: number[]) {
  const { width, height, left, right, top } = chartSize
  const bottom = height - 24
  const root = svg('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'story-chart-plot',
    role: 'img',
  })
  const max = Math.max(...values, 1)
  const min = Math.min(...values, 0)
  const span = max - min || 1
  const y = (value: number) => bottom - ((value - min) / span) * (bottom - top)
  const step = (width - left - right) / values.length
  const x = (index: number) => left + step * (index + 0.5)

  // The lines of the grid, with the value of each one.
  for (let line = 0; line <= 4; line++) {
    const value = min + (span * line) / 4
    const at = y(value)
    root.append(
      svg('line', {
        x1: left,
        x2: width - right,
        y1: at,
        y2: at,
        class: 'story-chart-grid',
      })
    )
    const label = svg('text', {
      x: left - 6,
      y: at + 3,
      class: 'story-chart-tick',
      'text-anchor': 'end',
    })
    label.textContent = String(Math.round(value * 10) / 10)
    root.append(label)
  }
  values.forEach((_, index) => {
    const label = svg('text', {
      x: x(index),
      y: height - 8,
      class: 'story-chart-tick',
      'text-anchor': 'middle',
    })
    label.textContent = String(index + 1)
    root.append(label)
  })

  if (kind === 'bar') {
    const bar = Math.min(step * 0.6, 40)
    values.forEach((value, index) => {
      const from = y(Math.max(value, 0))
      const to = y(Math.min(value, 0))
      root.append(
        svg('rect', {
          x: x(index) - bar / 2,
          y: from,
          width: bar,
          height: Math.max(to - from, 1),
          rx: 3,
          class: 'story-chart-bar',
        })
      )
    })
    return root
  }

  const points = values.map((value, index) => `${x(index)},${y(value)}`)
  if (kind === 'area') {
    const base = y(Math.max(min, 0))
    root.append(
      svg('polygon', {
        points: [
          `${x(0)},${base}`,
          ...points,
          `${x(values.length - 1)},${base}`,
        ].join(' '),
        class: 'story-chart-area',
      })
    )
  }
  root.append(
    svg('polyline', { points: points.join(' '), class: 'story-chart-line' })
  )
  values.forEach((value, index) => {
    root.append(
      svg('circle', {
        cx: x(index),
        cy: y(value),
        r: 3.5,
        class: 'story-chart-dot',
      })
    )
  })
  return root
}

const Chart: MdxComponentSpec = {
  content: 'none',
  label: 'Chart',
  description: 'A chart of the numbers in `data`.',
  props: {
    kind: { type: 'enum', options: ['bar', 'line', 'area'], default: 'bar' },
    title: { type: 'string', label: 'Title' },
    data: { type: 'expression', label: 'Data' },
  },
  render: ({ props }) => {
    const dom = el('figure', 'story-chart')
    const update = (next: Props) => {
      const kind = textOf(next.kind, 'bar')
      const numbers = numbersOf(next.data)
      const values = numbers.length > 0 ? numbers.slice(0, 24) : sampleData
      const title = textOf(next.title, '')
      const plot = drawChart(kind, values)
      plot.setAttribute('aria-label', title || `A ${kind} chart`)
      dom.replaceChildren(plot)
      if (title) dom.append(el('figcaption', 'story-chart-title', title))
    }
    update(props)
    return { dom, update }
  },
}

const verifiedIcon =
  'M23 12l-2.44-2.79.34-3.69-3.61-.82-1.89-3.2L12 2.96 8.6 1.5 6.71 4.69 3.1 5.5l.34 3.7L1 12l2.44 2.79-.34 3.7 3.61.82L8.6 22.5l3.4-1.47 3.4 1.46 1.89-3.19 3.61-.82-.34-3.69L23 12zm-12.91 4.72l-3.8-3.81 1.48-1.48 2.32 2.33 5.85-5.87 1.48 1.48-7.33 7.35z'
const replyIcon =
  'M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z'
const repostIcon =
  'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z'
const likeIcon =
  'M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55l-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z'

// The same name always gets the same color.
function hueOf(name: string) {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) % 360
  return hash
}

function count(value: number) {
  if (!Number.isFinite(value) || value < 0) return '0'
  if (value >= 1e6) return `${Math.round(value / 1e5) / 10}M`
  if (value >= 1e3) return `${Math.round(value / 100) / 10}K`
  return String(Math.round(value))
}

function action(path: string, label: string, className = '') {
  const dom = el('span', `story-post-action ${className}`.trim())
  dom.append(icon(path, 'story-icon'), el('span', '', label))
  return dom
}

// A component with a prop of each type. Its view has no `update`, so
// the editor makes it again when a prop changes.
const Post: MdxComponentSpec = {
  content: 'none',
  label: 'Post',
  description: 'A post of a social feed, with a prop of each type.',
  props: {
    name: { type: 'string', label: 'Name', default: 'Anonymous' },
    handle: { type: 'string', label: 'Handle' },
    text: { type: 'string', label: 'Text' },
    likes: { type: 'number', label: 'Likes' },
    verified: { type: 'boolean', label: 'Verified' },
    size: {
      type: 'enum',
      label: 'Size',
      options: ['compact', 'regular'],
      default: 'regular',
    },
    onLike: { type: 'expression', label: 'On like' },
  },
  render: ({ props }) => {
    const name = textOf(props.name, 'Anonymous') || 'Anonymous'
    const handle = textOf(props.handle, name.toLowerCase().replace(/\W+/g, ''))
    const likes = numbersOf(props.likes)[0] ?? 0

    const dom = el('article', 'story-post')
    dom.dataset.size = textOf(props.size, 'regular')

    const avatar = el(
      'div',
      'story-post-avatar',
      String.fromCodePoint(name.codePointAt(0)!).toUpperCase()
    )
    avatar.style.setProperty('--story-hue', String(hueOf(name)))

    const head = el('div', 'story-post-head')
    head.append(el('span', 'story-post-name', name))
    if (props.verified === true)
      head.append(icon(verifiedIcon, 'story-icon story-post-verified'))
    head.append(el('span', 'story-post-handle', `@${handle} · 2h`))

    const body = el('div', 'story-post-body')
    body.append(head, el('p', 'story-post-text', textOf(props.text, '')))

    const actions = el('div', 'story-post-actions')
    actions.append(
      action(replyIcon, count(likes / 12)),
      action(repostIcon, count(likes / 5)),
      action(likeIcon, count(likes), 'like')
    )
    // The source of the handler, as the document has it.
    if (typeof props.onLike === 'object')
      actions.append(el('code', 'story-post-handler', props.onLike.expression))
    body.append(actions)

    dom.append(avatar, body)
    return { dom }
  },
}

const Kbd: MdxComponentSpec = {
  content: 'inline',
  label: 'Keyboard key',
  render: () => {
    const dom = el('kbd', 'story-kbd')
    return { dom, contentDOM: dom }
  },
}

/// The components of the MDX story.
export const components: Record<string, MdxComponentSpec> = {
  Callout,
  Chart,
  Post,
  Kbd,
}
