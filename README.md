# Usage-saver

> Claude Code 사용량 절약 모드 (v0.8.0)

## 소개

Claude Code는 한 번 읽은 파일·이미지·도구 출력이 **이후 모든 요청에 컨텍스트로 계속 따라붙습니다.**
큰 이미지 하나, 긴 Bash 출력 하나가 세션이 끝날 때까지 사용량을 키웁니다.

Usage-saver는 Claude Code 앱의 모드(플러그인 훅)로 동작하면서

- 너무 큰 이미지·파일 읽기를 **한 번 막고** 더 싼 방법(부분 읽기, 검색)을 안내하고,
- 컨텍스트가 커지면 한국어로 `/compact`·`/clear`를 권하고,
- 낭비가 생기기 쉬운 행동(같은 파일 반복 읽기, 제한 없는 검색 등)을 알림으로 알려 줍니다.

막는 것은 "큰 파일 읽기" 하나뿐이고, 같은 읽기를 다시 요청하면 통과합니다. 나머지는 모두 알림만 합니다.

## 작동 방식

```mermaid
flowchart LR
  U[사용자 요청] -->|prompt.submit| A[첫 요청 안내 / 컨텍스트 크기 점검]
  A --> M[모델]
  M -->|tool.call| R{Read인가?}
  R -- 큰 이미지·파일 --> D[1회 차단 + 대안 안내]
  R -- 그 외 --> T[낭비 패턴 점검 · 알림]
  D -->|같은 Read 재시도| P[통과]
  T --> X[도구 실행]
  M -->|turn.step| C[컨텍스트 15만/30만 토큰 → /compact·/clear 권유]
```

`hooks/register.ts`가 Claude Code 모드 API의 네 가지 이벤트에 연결됩니다.

| 이벤트 | 하는 일 |
|---|---|
| `tool.call` (Read) | 파일 크기를 `stat`으로 확인. 이미지 > 150KB, 전체 텍스트 읽기 > 200KB이면 1회 거부하고 모델에게 "offset/limit 또는 Grep을 쓰라"는 이유를 돌려줌. 같은 경로는 두 번째에 통과 |
| `tool.call` (전체) | 같은 파일 두 번째 읽기, `head_limit` 없는 Grep 내용 검색, 긴 Bash 출력(3만 자), 큰 WebFetch(4만 자), 스크린샷 5회마다 알림 |
| `prompt.submit` | 새 세션 첫 요청 때 "절약 모드가 켜져 있음" 안내(1회), 컨텍스트가 5만 토큰 이상인 상태에서 5분 넘게 쉰 뒤에는 캐시가 식었음을 알림 |
| `turn.step` | 응답의 usage로 컨텍스트 토큰(입력+캐시 읽기+캐시 생성+출력)을 계산해 15만에서 `/compact`, 30만에서 `/clear` 권유하고 상태줄에 표시. Opus 사용 시 가벼운 모델 권유(1회). 서브에이전트 응답은 제외 |

알림은 앱 토스트(15초)와 로그(`[usage-saver] ...`)로 함께 표시됩니다.

## 설치

필요: Node.js, Claude Code 데스크톱 앱(또는 CLI)

1. 이 저장소를 원하는 곳에 둡니다. 예: `C:\Users\<이름>\.claude\my-mods\usage-saver`
2. 터미널에서:
   ```bash
   node <폴더경로>/setup.js install
   ```
3. 새 세션을 시작하고 "모드를 켤까요?"에서 **Turn them on**.

`setup.js`는 `~/.claude/settings.json`의 `env`(`CLAUDE_CODE_PLUGIN_DIRS`와 기준값)만 수정하며, 처음 한 번 `settings.json.bak` 백업을 만듭니다.

### setup.js 명령

| 명령 | 내용 |
|---|---|
| `install` | 등록 (기본 기준값) |
| `test` | 등록 + 실험용 낮은 기준값 (알림 100k, 정리 150k, 이미지·텍스트 20KB) |
| `pro` | Pro 요금제용 (알림 100k, 정리 200k, 이미지·텍스트 100KB, Bash 1.5만 자, 웹 2만 자) |
| `normal` | 기준값만 기본으로 |
| `status` | 등록 상태·현재 기준값 확인 |
| `uninstall` | 제거 |

### 기준값 (환경변수로 조절)

| 변수 | 기본값 | 단위 |
|---|---|---|
| `USAGE_SAVER_COMPACT_AT` | 150000 | 컨텍스트 토큰 |
| `USAGE_SAVER_CLEAR_AT` | 300000 | 컨텍스트 토큰 |
| `USAGE_SAVER_IMAGE_KB` | 150 | KB |
| `USAGE_SAVER_TEXT_KB` | 200 | KB |
| `USAGE_SAVER_BASH_CHARS` | 30000 | 문자 수 |
| `USAGE_SAVER_FETCH_CHARS` | 40000 | 문자 수 |
| `USAGE_SAVER_TIPS` | (켜짐) | `off`이면 알림 끔 |

## 분석 스크립트

```bash
node scripts/usage-report.js <~/.claude/projects 경로>   # 세션별 사용량 집계
node scripts/replay.js <~/.claude/projects 경로>         # 과거 기록에 규칙을 적용했을 때 추정 절감(상한치)
```

두 스크립트의 "유효 토큰"은 다음 가중치로 계산합니다(요금 비율 근사):

```
유효 토큰 = 입력 + 캐시 읽기 × 0.1 + 캐시 생성 × 2 + 출력 × 5
```

`replay.js` 결과는 규칙이 모두 지켜졌다고 가정한 **상한 추정치**이며 실제 절감과 다를 수 있습니다.

## 폴더 구조

```
.claude-plugin/plugin.json   모드 메타데이터
hooks/hooks.json             훅 모듈 목록
hooks/register.ts            훅 본체
hooks/register.test.ts       테스트
setup.js                     설치·설정 스크립트
scripts/usage-report.js      사용량 집계
scripts/replay.js            절감 효과 추정
usage-saver-intro.pdf        소개 자료
```

`.claude-plugin/types/`(Claude Code가 생성하는 타입 정의)는 저장소에 포함하지 않았습니다. 세션을 시작하면 자동으로 다시 생깁니다.
