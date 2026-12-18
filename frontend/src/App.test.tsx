// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('shows the sample and searches for a guest without changing their table', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'ok' }) })
  vi.stubGlobal('fetch', fetch)
  render(<App />)
  await screen.findByText('API connected')
  expect(fetch).toHaveBeenCalledWith('/api/health', expect.any(Object))
  expect(screen.getAllByRole('article')).toHaveLength(3)
  const input = screen.getByRole('textbox', { name: 'Find a guest' })
  fireEvent.change(input, { target: { value: ' HARI ' } })
  expect(screen.getAllByRole('article')).toHaveLength(1)
  expect(screen.getByText('Table K')).toBeTruthy()
  expect(screen.getByText('Hari')).toBeTruthy()
  fireEvent.change(input, { target: { value: 'nobody' } })
  expect(screen.getByRole('status').textContent).toContain('No guest matches')
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
  expect(screen.getAllByRole('article')).toHaveLength(3)
})

it('keeps the sample available offline and retries the health check', async () => {
  vi.stubGlobal('fetch', vi.fn()
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'ok' }) }))
  render(<App />)
  await screen.findByText('API offline')
  expect(screen.getByText('Asha')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Check connection/ }))
  await screen.findByText('API connected')
})
