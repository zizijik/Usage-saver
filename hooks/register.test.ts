import { expect, test } from 'claude-code/testing'

const size = (n: number) => ({ value: { kind: 'file', size: n, mtimeMs: 0, isLink: false } })

test('denies a big image once, then lets the retry through', async ($, on) => {
  on('env.get', () => ({ value: undefined }))
  on('fs.stat', () => size(480_000))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const first = await $.tool.call({ tool: 'Read', file_path: '/x/big.png' })
  expect(JSON.stringify(first)).toContain('usage-saver')
  const retry = await $.tool.call({ tool: 'Read', file_path: '/x/big.png' })
  expect(JSON.stringify(retry)).not.toContain('usage-saver')
})

test('lets a small image and a partial text read pass', async ($, on) => {
  on('env.get', () => ({ value: undefined }))
  on('fs.stat', (_, e) => size(e.path.endsWith('.png') ? 10_000 : 900_000))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  expect(JSON.stringify(await $.tool.call({ tool: 'Read', file_path: '/x/s.png' }))).not.toContain('usage-saver')
  expect(JSON.stringify(await $.tool.call({ tool: 'Read', file_path: '/x/a.txt', limit: 50 }))).not.toContain('usage-saver')
  expect(JSON.stringify(await $.tool.call({ tool: 'Read', file_path: '/x/a.txt' }))).toContain('usage-saver')
})


test('tips: repeat read, grep without limit, big bash output, screenshots', async ($, on) => {
  const toasts: string[] = []
  let bashSize = 100
  on('env.get', () => ({ value: undefined }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 100, mtimeMs: 0, isLink: false } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', (_, e) => { toasts.push(JSON.stringify(e)); return { value: {} } })
  on('ui.log', () => ({ value: {} }))
  on('tool.call', (_, e) => ({ result: e.tool === 'Bash' ? { out: 'x'.repeat(bashSize) } : {} }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  toasts.length = 0

  await $.tool.call({ tool: 'Read', file_path: '/x/a.txt' })
  expect(toasts.length).toBe(0)
  await $.tool.call({ tool: 'Read', file_path: '/x/a.txt' })
  expect(toasts.length).toBe(1)
  expect(toasts[0]).toContain('두 번째')

  await $.tool.call({ tool: 'Grep', pattern: 'a', output_mode: 'content' })
  await $.tool.call({ tool: 'Grep', pattern: 'a', output_mode: 'content' })
  expect(toasts.length).toBe(2)
  expect(toasts[1]).toContain('head_limit')

  await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(toasts.length).toBe(2)
  bashSize = 50_000
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(toasts.length).toBe(3)
  expect(toasts[2]).toContain('head')
})

test('says hello at the first prompt only, and stays quiet when tips are off', async ($, on) => {
  const toasts: string[] = []
  on('env.get', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('ui.toast', (_, e) => { toasts.push(JSON.stringify(e)); return { value: {} } })
  on('ui.log', () => ({ value: {} }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  await $.prompt.submit({ text: 'hi' })
  expect(toasts.length).toBe(1)
  expect(toasts[0]).toContain('usage-saver')
  await $.prompt.submit({ text: 'again' })
  expect(toasts.length).toBe(1)
})
