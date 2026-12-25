import { fireEvent, render, waitFor } from '@testing-library/vue'
import { expect, test, vi } from 'vitest'
import { ref } from 'vue'

import { defaultConfig } from '../config'
import { LanguagePicker } from '../view/components/language-picker'

test('positions and sizes the language list on open, resize and scroll', async () => {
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
    const list = picker.getByRole('listbox')
    Object.defineProperty(list, 'offsetHeight', { value: 150 })
    await waitFor(() => expect(menu.style.top).toBe('350px'))
    expect(menu.dataset.placement).toBe('top-start')
    // Neither side fits. Reserve 50px for the search row and padding.
    Object.defineProperty(root, 'clientHeight', { value: 300 })
    top = 160
    await fireEvent.resize(window)
    await waitFor(() => expect(list.style.maxHeight).toBe('110px'))

    top = 10
    await fireEvent.scroll(window)
    await waitFor(() => expect(menu.style.top).toBe('40px'))
    expect(menu.dataset.placement).toBe('bottom-start')
    expect(list.style.maxHeight).toBe('210px')
  } finally {
    Reflect.deleteProperty(root, 'clientHeight')
    Reflect.deleteProperty(root, 'clientWidth')
  }
})
