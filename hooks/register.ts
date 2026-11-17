import type { Register } from 'claude-code'

const IMAGE = /\.(png|jpe?g|gif|webp|bmp)$/i
const TOAST_MS = 15_000
const IDLE_MS = 5 * 60 * 1000
const BASH_CHARS = 30_000
const FETCH_CHARS = 40_000
const SHOT_EVERY = 5

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v)
  return v !== undefined && Number.isFinite(n) && n > 0 ? n : fallback
}
const kb = (n: number) => `${Math.round(n / 1024)}KB`
const k = (n: number) => `${Math.round(n / 1000)}k`

type Ui = { ui: { toast: (text: string, o?: { timeoutMs: number }) => void; log: (text: string) => void } }

const counts = new Map<string, number>()
const said = new Set<string>()

function say($: Ui, text: string) {
  $.ui.toast(text, { timeoutMs: TOAST_MS })
  $.ui.log(`[usage-saver] ${text}`)
}

function once($: Ui, key: string, text: string) {
  if (said.has(key)) return
  said.add(key)
  say($, text)
}

function bump(key: string) {
  const n = (counts.get(key) ?? 0) + 1
  counts.set(key, n)
  return n
}

export const register: Register = on => {
  const denied = new Set<string>()
  let context = 0
  let lastAt = 0
  let level = 0

  on('tool.call', { tool: 'Read' }, async ($, e, next) => {
    const imageLimit = num(await $.env.get('USAGE_SAVER_IMAGE_KB'), 150) * 1024
    const textLimit = num(await $.env.get('USAGE_SAVER_TEXT_KB'), 200) * 1024
    const stat = await $.fs.stat(e.file_path).catch(() => undefined)
    if (stat === undefined || denied.has(e.file_path)) return next(e)

    const isImage = IMAGE.test(e.file_path)
    const isWhole = e.offset === undefined && e.limit === undefined
    const isTooBig = isImage ? stat.size > imageLimit : isWhole && stat.size > textLimit
    if (!isTooBig) return next(e)

    denied.add(e.file_path)
    $.ui.status(`큰 파일 읽기 차단: ${kb(stat.size)}`)
    say($, isImage
      ? `${kb(stat.size)}짜리 이미지 읽기를 막았습니다. 읽으면 이후 모든 요청에 계속 따라붙어 사용량이 커집니다. 이미지를 줄이거나 잘라서 읽거나, 글자만 필요하면 텍스트로 확인하시길 권합니다. 꼭 필요하면 같은 요청을 다시 하면 읽힙니다.`
      : `${kb(stat.size)}짜리 파일 읽기를 막았습니다. 읽으면 이후 모든 요청에 계속 따라붙어 사용량이 커집니다. 필요한 부분만 읽으시길 권합니다: "100번째 줄부터 50줄만 읽어줘"처럼 요청(offset/limit)하거나, 찾는 내용이 있으면 검색(Grep)을 쓰세요. 꼭 전체가 필요하면 같은 요청을 다시 하면 읽힙니다.`)

    const advice = isImage
      ? '이미지를 줄이거나 잘라서 읽거나, 텍스트 도구로 내용을 확인하세요. 꼭 필요하면 같은 Read를 다시 시도하면 통과합니다.'
      : 'offset/limit으로 필요한 부분만 읽거나 Grep으로 찾으세요. 꼭 필요하면 같은 Read를 다시 시도하면 통과합니다.'
    return { deny: `${$.plugin.name}: ${e.file_path}는 ${kb(stat.size)}라서 이후 모든 호출에 컨텍스트로 남습니다. ${advice} 사용자에게 한국어로 이 사실을 짧게 알려 주세요.` }
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    if ((await $.env.get('USAGE_SAVER_TIPS')) === 'off') return next(e)
    const input = e as unknown as Record<string, unknown>

    if (e.tool === 'Read' && typeof input.file_path === 'string') {
      const n = bump(`read:${input.file_path}`)
      if (n === 2) {
        say($, `같은 파일을 두 번째 읽습니다(${String(input.file_path).split(/[\\/]/).pop()}). 이미 읽은 내용은 대화에 남아 있어 다시 읽을 필요가 없을 수 있습니다.`)
      }
    }

    if (e.tool === 'Grep' && input.output_mode === 'content' && input.head_limit === undefined) {
      once($, 'grep', '결과 개수 제한 없이 내용(content) 검색을 합니다. head_limit으로 줄이거나 파일 목록 모드부터 쓰시길 권합니다.')
    }

    if (typeof e.tool === 'string' && /computer$/.test(e.tool) && input.action === 'screenshot') {
      const n = bump('shot')
      if (n >= SHOT_EVERY && n % SHOT_EVERY === 0) {
        say($, `스크린샷을 ${n}번째 찍습니다. 한 장마다 이후 모든 요청에 따라붙으니, 글자 확인은 페이지 텍스트 읽기(get_page_text)가 훨씬 가볍습니다.`)
      }
    }

    const ran = await next(e)
    const size = JSON.stringify(ran).length
    const bashChars = num(await $.env.get('USAGE_SAVER_BASH_CHARS'), BASH_CHARS)
    const fetchChars = num(await $.env.get('USAGE_SAVER_FETCH_CHARS'), FETCH_CHARS)

    if (e.tool === 'Bash' && size > bashChars) {
      say($, `명령 출력이 약 ${k(size)}자입니다. 뒤에 | head -50 또는 | tail -50을 붙여 필요한 부분만 보시길 권합니다.`)
    }
    if (e.tool === 'WebFetch' && size > fetchChars) {
      say($, `웹 페이지 가져오기 결과가 약 ${k(size)}자입니다. 필요한 정보만 요청하거나 검색 결과 요약을 쓰시길 권합니다.`)
    }
    return ran
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    if (e.isMeta === undefined && (await $.env.get('USAGE_SAVER_TIPS')) !== 'off') {
      once($, 'hello', '사용량 절약 모드(usage-saver)가 켜져 있습니다. 큰 파일 읽기, 긴 대화, 반복 작업에서 사용량이 낭비될 때 알림과 함께 아끼는 방법을 알려 드립니다. 끄려면 환경변수 USAGE_SAVER_TIPS=off.')
    }
    if (e.isMeta === undefined && lastAt > 0 && context >= 50_000 && (await $.env.get('USAGE_SAVER_TIPS')) !== 'off') {
      const gap = (await $.clock.now()) - lastAt
      if (gap > IDLE_MS) {
        say($, `${Math.round(gap / 60000)}분 쉬어서 캐시가 식었습니다. 이번 요청은 컨텍스트 ${k(context)} 전체를 다시 저장하느라 비쌉니다. 이어서 할 일이 아니면 /clear를 권합니다.`)
      }
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.step', async function* ($, e, next) {
    const response = yield* next(e)
    const u = response.usage
    if (e.agentId !== undefined || u === null) return response

    context = u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens + u.output_tokens
    lastAt = await $.clock.now()

    if (/opus/i.test(u.model) && (await $.env.get('USAGE_SAVER_TIPS')) !== 'off') {
      once($, 'opus', '지금 Opus 모델을 쓰고 있습니다. 단순한 작업이면 가벼운 모델(Sonnet)이 같은 일을 훨씬 적은 사용량으로 해 줍니다. 어려운 판단에만 Opus를 쓰시길 권합니다.')
    }

    const compactAt = num(await $.env.get('USAGE_SAVER_COMPACT_AT'), 150_000)
    const clearAt = num(await $.env.get('USAGE_SAVER_CLEAR_AT'), 300_000)
    const now = context >= clearAt ? 2 : context >= compactAt ? 1 : 0

    if (now < level) level = now
    if (now > level) {
      level = now
      say(
        $,
        now === 2
          ? `컨텍스트가 ${k(context)}까지 커졌습니다. 다음 작업이 지금 내용과 관련 없다면 /clear, 이어서 하신다면 지금 /compact 하시길 권합니다. 요청마다 이 전체를 다시 읽어 사용량이 크게 늘어납니다.`
          : `컨텍스트가 ${k(context)}까지 커졌습니다. 작업이 한 단락 끝나는 지점에서 /compact로 요약해 두시길 권합니다.`,
      )
    }
    $.ui.status(now === 0 ? undefined : `컨텍스트 ${k(context)} · ${now === 2 ? '/clear 또는 /compact 권장' : '/compact 권장'}`)

    return response
  })
}
