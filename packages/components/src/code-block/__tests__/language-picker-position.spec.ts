import { fireEvent, render, waitFor } from '@testing-library/vue'
import { expect, test, vi } from 'vitest'
import { ref } from 'vue'

import { defaultConfig } from '../config'
import { LanguagePicker } from '../view/components/language-picker'

test('opens above the button near the bottom and follows it on scroll', async () => {
  const picker = render(LanguagePicker, {
    props: {
      config: defaultConfig,
      language: ref(''),
      getReadOnly: () => false,
      getAllLanguages: () => [{ name: 'Python', alias: ['py'] }],
      setLanguage: vi.fn(),
    },
  })
  const button = picker.getByRole('button')
  const menu = picker.container.querySelector<HTMLElement>('.language-picker')!
  Object.defineProperties(menu, {
    offsetWidth: { value: 200 },
    offsetHeight: { value: 200 },
  })
  let top = 550
  button.getBoundingClientRect = () => new DOMRect(10, top, 80, 30)
  const root = document.documentElement
  Object.defineProperties(root, {
    clientWidth: { configurable: true, value: 800 },
    clientHeight: { configurable: true, value: 600 },
  })
  try {
    await fireEvent.click(button)
    await waitFor(() => expect(menu.style.top).toBe('350px'))
    top = 10
    await fireEvent.scroll(window)
    await waitFor(() => expect(menu.style.top).toBe('40px'))
  } finally {
    Reflect.deleteProperty(root, 'clientHeight')
    Reflect.deleteProperty(root, 'clientWidth')
  }
})
