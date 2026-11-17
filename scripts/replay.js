#!/usr/bin/env node
// Estimates how many effective tokens usage-saver's rules could have saved in past sessions.
// usage: node replay.js <projects dir>   (upper-bound estimate, see notes printed at the end)
const fs = require('fs'), path = require('path')
const root = process.argv[2]
if (!root) { console.error('usage: node replay.js <projects dir>'); process.exit(2) }
const IMG_B = 150 * 1024, TXT_B = 200 * 1024, BASH_C = 30000, FETCH_C = 40000, IDLE = 5 * 60 * 1000
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
  const p = path.join(d, e.name)
  return e.isDirectory() ? walk(p) : e.name.endsWith('.jsonl') ? [p] : []
})
const isImg = p => /\.(png|jpe?g|gif|webp|bmp)$/i.test(p || '')
const chars = c => JSON.stringify(c ?? '').length
const tot = { sessions: 0, eff: 0, save: {}, hits: {} }
const add = (k, saved) => { tot.save[k] = (tot.save[k] || 0) + saved; tot.hits[k] = (tot.hits[k] || 0) + 1 }

for (const f of walk(root)) {
  const calls = [], byId = new Map(), results = new Map(), times = []
  for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!l) continue
    let d; try { d = JSON.parse(l) } catch { continue }
    const m = d.message
    if (!m || typeof m !== 'object') continue
    if (d.type === 'assistant' && m.usage) {
      const key = m.id || String(calls.length)
      const entry = byId.get(key) || { uses: [], usage: null, ts: d.timestamp, model: m.model }
      entry.usage = m.usage
      for (const c of m.content || []) if (c.type === 'tool_use') entry.uses.push(c)
      if (!byId.has(key)) { byId.set(key, entry); calls.push(entry) }
    }
    if (d.type === 'user' && Array.isArray(m.content)) {
      for (const c of m.content) if (c.type === 'tool_result') results.set(c.tool_use_id, chars(c.content))
      if (d.timestamp) times.push(Date.parse(d.timestamp))
    }
  }
  if (!calls.length) continue
  tot.sessions++
  const ctx = calls.map(c => (c.usage.input_tokens || 0) + (c.usage.cache_read_input_tokens || 0) + (c.usage.cache_creation_input_tokens || 0))
  for (const c of calls) tot.eff += (c.usage.input_tokens || 0) + (c.usage.cache_read_input_tokens || 0) * 0.1 + (c.usage.cache_creation_input_tokens || 0) * 2 + (c.usage.output_tokens || 0) * 5
  const first = ctx.findIndex(x => x >= 150000)
  if (first >= 0) {
    let saved = 0
    for (let j = first + 1; j < ctx.length; j++) saved += Math.max(0, ctx[j] - 80000) * 0.1
    const cost = ctx[first] * 0.1 + 3000 * 5 + 80000 * 2
    if (saved > cost) add('컨텍스트 15만 도달 시 /compact (알림을 따랐다면)', saved - cost)
  }
  const seen = new Map(), shots = { n: 0 }
  calls.forEach((c, i) => {
    if (i + 1 >= calls.length) return
    const delta = Math.max(0, ctx[i + 1] - ctx[i] - (c.usage.output_tokens || 0))
    const per = delta / Math.max(1, c.uses.length)
    const rest = calls.length - 1 - i
    const cost = per * (2 + 0.1 * rest)
    for (const u of c.uses) {
      const inp = u.input || {}, size = results.get(u.id) || 0
      if (u.name === 'Read') {
        const bytes = isImg(inp.file_path) ? size * 0.75 : size
        if (bytes > (isImg(inp.file_path) ? IMG_B : TXT_B) && inp.limit === undefined) add('큰 이미지/파일 차단', cost)
        const n = (seen.get(inp.file_path) || 0) + 1; seen.set(inp.file_path, n)
        if (n >= 2) add('같은 파일 반복 읽기', cost)
      } else if (u.name === 'Bash' && size > BASH_C) add('긴 명령 출력', cost * 0.8)
      else if (u.name === 'WebFetch' && size > FETCH_C) add('큰 웹 가져오기', cost * 0.8)
      else if (u.name === 'Grep' && inp.output_mode === 'content' && inp.head_limit === undefined && size > BASH_C) add('제한 없는 Grep', cost * 0.8)
      else if (/computer$/.test(u.name) && inp.action === 'screenshot') { shots.n++; if (shots.n >= 5 && shots.n % 5 === 0) add('스크린샷 연속(5회마다)', cost * 0.5) }
    }
  })
  for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] > IDLE && ctx[Math.min(i, ctx.length - 1)] >= 50000) add('5분 이상 쉼(캐시 식음, 횟수만)', 0)
}
const rows = Object.keys(tot.hits).map(k => [k, tot.hits[k], Math.round(tot.save[k])]).sort((a, b) => b[2] - a[2])
console.log(`분석한 세션 ${tot.sessions}개, 실제 유효 토큰 합계 ${Math.round(tot.eff).toLocaleString()}`)
console.log('규칙별 (감지 횟수, 추정 절감 유효 토큰, 전체 대비 %)')
let sum = 0
for (const [k, n, s] of rows) { sum += s; console.log(`- ${k}: ${n}회, ${s.toLocaleString()} (${(100 * s / tot.eff).toFixed(1)}%)`) }
console.log(`합계 추정 절감 ${sum.toLocaleString()} (${(100 * sum / tot.eff).toFixed(1)}%)`)
console.log('주의: 상한 추정치입니다. 막힌 읽기를 Claude가 실제로 건너뛰거나 줄였다는 가정이며, 겹치는 규칙은 중복 계산될 수 있습니다.')
