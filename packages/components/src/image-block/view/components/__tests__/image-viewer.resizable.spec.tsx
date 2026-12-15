import { render } from '@testing-library/vue'
import { expect, test } from 'vitest'
import { ref } from 'vue'

import { ImageViewer } from '../image-viewer'

test('shows no resize handle and ignores the ratio when not resizable', () => {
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

  const resizable = render(ImageViewer, { props: props(true) })
  expect(resizable.container.querySelector('.image-resize-handle')).toBeTruthy()

  const fixed = render(ImageViewer, { props: props(false) })
  expect(fixed.container.querySelector('.image-resize-handle')).toBeNull()
})
