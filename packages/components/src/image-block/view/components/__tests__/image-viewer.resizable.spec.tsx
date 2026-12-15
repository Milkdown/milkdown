import { render } from '@testing-library/vue'
import { describe, expect, test } from 'vitest'
import { ref } from 'vue'

import { ImageViewer } from '../image-viewer'

const props = (resizable: boolean) => ({
  src: ref('https://example.com/photo.png'),
  alt: ref(null),
  caption: ref(''),
  ratio: ref(0.5),
  selected: ref(false),
  readonly: ref(false),
  setAttr: () => {},
  config: {
    captionIcon: '💬',
    captionPlaceholderText: 'Image caption',
    imageIcon: '🖼️',
    uploadButton: 'Upload',
    confirmButton: 'Confirm',
    uploadPlaceholderText: 'or paste an image URL',
    onUpload: async () => 'https://example.com/photo.png',
    resizable,
  },
})

/// Render the viewer in an image block host that is wide enough for the
/// image, load an image of 400x200, and give back the image.
function loadImage(resizable: boolean) {
  const host = document.createElement('div')
  host.className = 'milkdown-image-block'
  host.getBoundingClientRect = () => ({ width: 800 }) as DOMRect
  document.body.appendChild(host)

  const { container } = render(ImageViewer, {
    props: props(resizable),
    container: host,
  })
  const image = container.querySelector<HTMLImageElement>(
    'img[data-type="image-block"]'
  )!
  Object.defineProperty(image, 'naturalWidth', { value: 400 })
  Object.defineProperty(image, 'naturalHeight', { value: 200 })
  image.dispatchEvent(new Event('load'))
  return { container, image }
}

describe('an image viewer', () => {
  test('shows the resize handle and the ratio when resizable', () => {
    const { container, image } = loadImage(true)
    expect(container.querySelector('.image-resize-handle')).toBeTruthy()
    expect(image.style.height).toBe('100px')
  })

  test('shows no resize handle and ignores the ratio when not resizable', () => {
    const { container, image } = loadImage(false)
    expect(container.querySelector('.image-resize-handle')).toBeNull()
    expect(image.style.height).toBe('200px')
  })
})
