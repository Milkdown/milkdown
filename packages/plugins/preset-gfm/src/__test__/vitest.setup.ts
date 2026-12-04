// Mock missing DOM APIs that ProseMirror needs but JSDOM doesn't provide
// A spec that runs in the node environment has no DOM to mock.
if (typeof document !== 'undefined') {
  // Mock elementFromPoint
  if (!document.elementFromPoint) {
    document.elementFromPoint = () => null
  }

  // Mock getClientRects for all elements
  Object.defineProperty(Element.prototype, 'getClientRects', {
    value: function () {
      return {
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      }
    },
  })

  Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
    value: function () {
      return {
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        toJSON: () => ({}),
      }
    },
  })

  // Mock Range methods
  Object.defineProperty(Range.prototype, 'getClientRects', {
    value: function () {
      return {
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      }
    },
  })

  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    value: function () {
      return {
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        toJSON: () => ({}),
      }
    },
  })

  // Mock scrollIntoView
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    value: function () {},
  })

  // Mock Selection.modify, which prosemirror-view calls to put the caret on the
  // right side of a line wrap after a mouse selection
  Object.defineProperty(Selection.prototype, 'modify', {
    value: function () {},
  })
}
