# Paseo Grid View — 스펙 v0.1

작성일: 2026-12-05 · 대상: Paseo 0.19.1 (daemon·app) · 상태: Draft

## 1. 한 줄 요약

Paseo에 연결된 모든 호스트의 **실행 중 세션(agent + terminal)** 을 한 화면에 축소 타일 그리드로 보여준다. 타일은 실시간으로 갱신되고, 상단 탭에서 호스트를 토글하며, 타일을 누르면 해당 워크스페이스로 이동한다.

## 2. 목표 / 비목표

**목표**

- G1. 전체 호스트·전체 워크스페이스의 세션을 한 화면에서 훑어본다.
- G2. Agent 세션(chat)은 타임라인이 스트리밍되는 모습이 타일에 보인다.
- G3. Terminal 세션은 화면 출력이 타일에 보인다. 터미널 안에서 직접 실행한 `claude`, `codex` CLI도 터미널로서 그대로 보인다.
- G4. 상단 탭으로 호스트를 켜고 끈다.
- G5. 타일 클릭으로 해당 워크스페이스(가능하면 해당 agent/terminal 탭)로 이동한다.

**비목표 (v1)**

- 타일 안에서 프롬프트 전송. (권한 응답과 선택형 질문 답변은 1.6에서 지원한다. 12장)
- 터미널 안 CLI의 provider 자동 판별(Claude인지 Codex인지). 7.3 참고.
- 그리드에 아카이브된 세션 표시. (과거 세션은 1.7의 타임라인 화면에서 본다. 13장)
- 서버(daemon) 측 코드. v1은 client entry만 쓴다.

## 3. 용어

| 용어 | 뜻 |
| --- | --- |
| 세션 | Paseo agent 1개 또는 workspace terminal 1개 |
| 타일 | 세션 1개의 축소 미리보기 카드 |
| 호스트 | Paseo app에 등록된 daemon. `useHosts()`의 `serverId` 단위 |

## 4. 플랫폼 근거 (API 검증 상태)

`[T]` = 설치된 `@getpaseo/plugin@0.19.1` 타입 정의로 확인. `[D]` = 공개 문서에만 있음. `[R]` = 로컬 CLI로 실제 실행 확인. `[M]` = M0 스파이크로 앱에서 실측. `[?]` = 미검증.

| 필요 기능 | API | 상태 |
| --- | --- | --- |
| 호스트 목록 + 상태 | `useHosts(): { serverId, label, status: idle\|connecting\|online\|offline\|error }[]` | [T] |
| 호스트별 SDK | `getPaseoClient(serverId): PaseoApi` (online 호스트만) | [T] |
| 전 호스트 agent 목록 | `useAgents(query)`, `Query.hosts?: string[]`, `where`, `orderBy`, `groupBy` | [T] |
| 전 호스트 terminal 목록 | `useTerminals(query)` | [T] |
| 워크스페이스 정보 | `useWorkspace(ref, selector)`, `useWorkspaces(query)` | [T] |
| Agent 스냅샷 | `useAgent(ref, selector)`: `provider`, `status`, `title`, `model`, `requiresAttention`, `attentionReason`, `lastActivityAt`, `background`, `workspace` | [T] |
| Terminal 스냅샷 | `useTerminal(ref, selector)`: `title`, `isScript`, `workspace`, `createdAt` 뿐 | [T] |
| Agent 실시간 스트림 | `paseo.agents.ref(id).timeline.subscribe(handler)` → unsubscribe(`.ready`) | [T], [M] |
| Agent 초기 꼬리 | `timeline.refetch({ direction: "tail", limit })` → `entries[].item` | [T], [M] |
| Terminal 출력 | `terminals.ref(id).capture({ start, end, stripAnsi })` → `{ lines, totalLines }` | [T], [R] 약 0.12s (CLI 왕복 포함) |
| Terminal 스트림 | **공개 API 없음.** `observeTerminal`은 내부 `DaemonClientCore`에만 있고 `PaseoApi.terminals`에 노출되지 않음 | [T] |
| 워크스페이스 이동 | 스크린 props `navigation?.openWorkspace({ workspaceId, serverId })`, `openAgent(...)`. `navigation`은 optional. `focusHost`는 쓰지 않음(5.5) | [T], [M] |
| 터미널 탭 포커스 | `PluginTerminalHandle.focus()` (`terminals.ref(TerminalRef)`) | [T], 동작 [?] |
| 진입점 | `addScreen`, `addSidebarHeaderItem`(+`SidebarRow`, `openScreen`), `addCommandCenterItem` | [T] |
| 미니 렌더 부품 | `StreamedText`, `Markdown`, `ProviderIcon`, `Icon`, `FlatList`, `ScrollView` (`/client/ui`) | [T] |
| 축소 chat 컴포넌트 | `AgentChat` — 문서에는 있으나 0.19.1 패키지에 없음(10장 Q2) | [T] 없음 |

**핵심 제약**

1. **터미널은 "스트림"이 아니라 폴링이다.** 사용자가 체감하기에 스트리밍처럼 보이도록 짧은 주기로 `capture`한다(6.4).
2. **플러그인은 한 호스트에만 설치하면 된다.** 원격 호스트에 설치하지 않아도 전 호스트 세션을 읽는다(10장 Q1 실측).

## 5. UX

### 5.1 진입

- 사이드바 헤더 항목 "Grid" (`LayoutGrid` 아이콘) → `openScreen({ screenId: "grid" })`.
- Command Center: "Open session grid" (global context).

### 5.2 화면 구조

```
┌──────────────────────────────────────────────────────────┐
│ [All 12] [● MacBook 9] [● 회프 3] [○ office (offline)]   │  ← 호스트 탭 (토글)
│ 상태: [Running 4] [Attention 2] [Idle 5] [Error 0] [Terminal 3] │  ← 상태 토글
│ 정렬: 최근 활동 ▾                                          │
├──────────────────────────────────────────────────────────┤
│ ┌────────────┐ ┌────────────┐ ┌────────────┐ ┌──────────┐│
│ │◆ claude ●run│ │▣ Terminal 1│ │◆ codex idle│ │ ...      ││
│ │proj/branch │ │proj/branch │ │proj/branch │ │          ││
│ │──────────── │ │──────────── │ │──────────── │ │          ││
│ │…마지막 메시지│ │$ npm test  │ │✓ 완료       │ │          ││
│ │ 스트리밍 중▍│ │ PASS 12    │ │             │ │          ││
│ └────────────┘ └────────────┘ └────────────┘ └──────────┘│
└──────────────────────────────────────────────────────────┘
```

### 5.3 호스트 탭

- 첫 탭 "All" + 호스트마다 탭 1개. 라벨 = `label`, 뱃지 = 해당 호스트 세션 수, 점 색 = `status`.
- 동작: **단일 선택(라디오)**. 호스트 탭을 누르면 그 호스트 것만, "All"을 누르면 전부 보인다(2026-12-05 결정, 다중 토글에서 변경).
- offline/error 호스트는 탭은 보이되 비활성(회색), 타일 없음.
- 선택 상태는 M1에서 화면 로컬 상태다(화면을 다시 열면 초기화). params·설정 저장은 M4.
- **Paseo 내장 host picker와의 관계**: 내장 picker는 "이 플러그인 화면을 어느 호스트의 번들로 돌릴지"를 고른다. 우리 탭은 "어느 호스트의 세션을 보여줄지"를 고른다. 둘은 별개이며, 화면은 내장 picker 값과 무관하게 모든 호스트를 보여준다(Q1 실측으로 확정).

### 5.3a 상태 토글

- 호스트 탭 아래 칩 줄. **단일 선택(라디오)**: "All" + Waiting/Running/Finished/Error, 누른 상태만 보인다(2026-12-05 결정). Idle은 라디오가 아니라 구분선 뒤 별도 on/off 토글 칩이다(아래 5.3c). 개수 뱃지는 선택한 호스트 기준. 선택된 칩은 그 상태 색으로 채운다.
- 칩과 매핑 (한 세션은 한 칩에만 속하고, 위에서부터 먼저 맞는 칩이 우선). 그리드 정렬도 이 순서(단 Error가 Running 앞) → 같은 칩 안에서는 최근 활동순.

| 칩 | 조건 |
| --- | --- |
| Waiting | 승인 대기(`pendingPermissions`가 1개 이상 또는 `attentionReason === "permission"`) 또는 Generative UI 답변 대기(종료한 최신 턴의 답변 버튼이나 제출 폼), 또는 Jev가 답이 필요하다고 판정한 마지막 답변(19장). |
| Error | `status === "error"` 또는 `attentionReason === "error"` |
| Running | `status === "running"` 또는 `"initializing"` |
| Finished | `requiresAttention` (턴이 끝났고 아직 안 열어 본 세션) |
| Idle | 나머지 |
| Terminal | 모든 terminal. 하위 옵션으로 스크립트(`isScript`) 포함 여부 |

- 기본값: 전부 켜짐. `closed` agent와 `background` agent는 칩과 무관하게 항상 제외.
- 전부 끄면 빈 상태 + "필터를 켜세요" 안내.
- 선택 상태 저장은 호스트 탭과 같이 M4.

### 5.3c 종류·세션·정렬·검색 (2026-12-05 추가)

두 번째 줄 툴바. 모두 단일 선택이며 "All"이 기본.

| 컨트롤 | 값 | 규칙 |
| --- | --- | --- |
| 검색 | 자유 입력 | 공백으로 나눈 단어가 모두 들어 있어야 일치(대소문자 무시). 대상: agent 제목·provider·모델·라벨·호스트, 터미널 이름·호스트, 그리고 워크스페이스의 프로젝트·이름·제목·브랜치·경로·라벨(워크스페이스가 맞으면 그 안의 세션 전부). **대화 내용은 검색하지 않는다**(서버 검색 필요, 후속 후보) |
| 종류 | All / Chat / Terminal | 상태 칩 줄은 항상 보인다(2026-12-05 변경). Terminal이면 상태 칩이 터미널에 적용되고 개수도 터미널만 센다 |
| 세션 | All / Main / Sub | Sub = `parentAgentId`가 있는 agent(서브에이전트, btw 등). 터미널은 Main 취급, Sub에서는 숨김 |
| 정렬 | Status / Recent / Created / Name | 칩을 누를 때마다 순환. **Status는 채팅과 터미널을 함께** Waiting→Error→Running→Finished→Idle→상태 없는 터미널 순으로 정렬(같은 순위 안에서는 채팅 최근 활동순, 그 뒤 터미널 생성순). 터미널 상태는 훅 신호, 없으면 카드가 마지막으로 읽은 화면 추정(화면 밖으로 나가도 유지). 필터·개수에도 같은 기준을 쓴다. Recent/Created/Name에서는 터미널이 활동 시각이 없어 chat 뒤(2026-12-05 변경) |

- **Idle 토글**: 라디오(All/Waiting/Running/Finished/Error)와 독립인 on/off 칩(구분선 뒤, 개수·회색 틴트 유지). 켜면 라디오 선택에 **추가로** Idle을 보이고, 끄면(기본) 숨긴다. 예: All+Idle 켬 = 5개 상태 전부, Waiting+Idle 켬 = Waiting과 Idle, Running+Idle 끔 = Running만. "All" 개수는 Waiting+Running+Finished+Error(+Idle 켰을 때 Idle). 켜기 상태는 `showIdle`로 저장(기본 false, 예전에 저장된 `status: "idle"`은 null로 복원). 사이드바 진입은 Idle 토글을 바꾸지 않는다(2026-12-05 변경).
- 상태 칩(Waiting…Idle)은 chat에만 적용된다. 라디오로 상태를 하나 고르면 터미널은 숨긴다(Idle 토글은 터미널에 영향 없음). 상태 칩 개수는 호스트·세션·검색을 반영하고, 상태 선택 자체는 반영하지 않는다.
- **Provider 필터**: 상태 칩 줄 끝에 All / provider별(아이콘 포함). provider가 2종 이상일 때만 보인다. 고르면 터미널은 숨긴다.
- **Group**: None / Project / Host, 칩을 누를 때마다 순환. 그룹마다 제목·개수 헤더 행. 프로젝트 그룹 키는 `호스트/프로젝트`. Host 그룹일 때 카드의 호스트 라벨은 생략.
- **대화 내용 검색**: 검색어 2글자 이상이면 0.4초 멈춘 뒤 선택 호스트의 후보 agent마다 `timeline.refetch(tail 200)`을 동시 6개씩 읽어 사용자·답변 텍스트를 매칭한다. agent별 30초 캐시. 검색 중에는 "Searching…" 표시. 200개보다 오래된 대화는 검색되지 않는다.
- **선택 상태 저장**: 호스트·종류·세션·상태·Idle 토글·provider·정렬·그룹·밀도를 device 범위 settings(`grid-preferences`)에 0.5초 지연 저장, 다음에 열면 복원. 검색어는 저장하지 않는다. 저장된 호스트가 offline이면 All로 본다. device settings가 서버 등록 없이 동작하는지는 **미검증**이며, 실패하면 메모리 상태로만 동작한다.
- 렌더링: 그룹 헤더를 넣기 위해 FlatList를 "행" 단위(행마다 열 수만큼 카드)로 바꿨다. 보이는 행의 카드만 구독·폴링한다.

### 5.3b 정보 밀도 토글 (2026-12-05 추가)

상태 칩 줄 오른쪽에 **Simple / Standard / Detailed**. better-paseo의 Agent steps 3단계와 같은 구분이다. 기본 Standard.

| 단계 | 카드 높이 | 헤더 아래 | 뱃지 | 본문 |
| --- | --- | --- | --- | --- |
| Simple | 132 | 없음 | 없음 | 대화(사용자·답변) 마지막 2줄, 터미널 3줄 |
| Standard | 212 | 프로젝트 / 브랜치 | 호스트, 모델 | 연속된 도구 호출·생각을 `⚙ N steps · 마지막 도구` 한 줄로 접음. 6줄, 터미널 8줄 |
| Detailed | 280 | 프로젝트 / 브랜치 | + 모드, thinking, worktree, subagent, 백그라운드 작업 수, agent 라벨, 마지막 활동 시각 | 도구 호출을 한 줄씩 상태 표시(`…` `✓` `✗`)와 함께. 9줄, 터미널 10줄 |

터미널 Detailed 뱃지: script, worktree, 열린 시각.

### 5.4 타일

**카드 모양 (2026-12-05 변경, better-paseo Tasks 카드 참고)**: 위에서부터 `프로젝트 › 워크스페이스` 경로 줄(+All일 때 호스트) → 상태 링 + 2줄 제목 → pill 줄(provider 아이콘·모델·thinking, 브랜치, Detailed는 모드·worktree·subagent·백그라운드·라벨) → Waiting이면 `── Awaiting approval · 20m ──` 구분선 배너와 `도구 · 명령/경로` → 본문 미리보기 → `🕒 14:50  ⧗ 20m 28s`(마지막 활동 시각, 실행 중 턴 경과). 상태 링: Waiting 주황 빈 링, Running 강조색 채움, Finished 초록 채움, Error 빨강, Idle 회색. Waiting·Error 카드는 테두리와 옅은 배경도 상태 색. 제목 오른쪽에 상태 색 배지(Waiting/Running/…). 모델 pill은 provider 브랜드 색(Claude #D97757, Codex #10A37F), 브랜치 pill은 강조색으로 tint. 터미널은 보라(#A78BFA). Allow/Deny 버튼은 1.6에서 추가했다(12장).

이하 원래 설계(본문 규칙은 유지):

공통 헤더 (1~2줄):

- 아이콘: agent는 `ProviderIcon(provider)`, terminal은 `SquareTerminal`.
- 제목: agent `title ?? provider`, terminal `title`.
- 부제: `projectDisplayName / branch` (워크스페이스 스냅샷).
- 상태 칩: `running`(초록 펄스) / `idle` / `initializing` / `error`(빨강). `requiresAttention`이면 테두리 강조 + `attentionReason`(permission·finished·error) 표기.
- 우상단: 호스트 라벨(호스트 2개 이상일 때만).

본문 (고정 높이, 기본 약 8~10줄):

- **Agent 타일**: 최근 타임라인 아이템 몇 개를 압축 렌더.
  - `assistant_message` → 마지막 N줄 텍스트, 스트리밍 중이면 `StreamedText`.
  - `user_message` → 한 줄, 흐린 색.
  - 도구 호출(`tool_call` 아이템, 호출 ID로 덮어쓰기) → `▸ toolName target` 한 줄.
  - `reasoning` → "생각 중…" 한 줄. `permission_requested` → 경고색 한 줄.
- **Terminal 타일**: `capture` 마지막 N줄, monospace, `stripAnsi: true`. 줄 끝은 잘라서(ellipsis) 표시.

크기·배치:

- 열 수 = 화면 폭 / 타일 최소폭(약 280px). `layout.compact`이면 1열.
- 정렬 기본값: `requiresAttention` 우선 → `lastActivityAt` 내림차순. terminal은 활동 시각이 없어 `createdAt` 기준(7.2).

### 5.4a Idle 카드 액션 (2026-12-05 추가)

- 모든 카드(Simple 포함) 오른쪽 아래에 **Reveal in sidebar** 아이콘 버튼(web·데스크톱만). 그리드를 연 채로 Paseo 사이드바를 그 워크스페이스 행으로 스크롤하고 행을 깜빡인다. 닫힌 사이드바, 접힌 그룹, "Show more"는 필요한 것만 펼치고, 찾지 못하면 되돌린 뒤 토스트로 알린다. 호스트 필터가 켜져 있고 그 카드의 호스트만 빠져 있으면 사이드바 표시 메뉴를 대신 눌러 호스트를 추가하고 토스트로 알린다(공식 `focusHost`는 다른 호스트와 프로젝트·라벨 필터를 지우고 화면도 이동하므로 쓰지 않는다). 추가해도 행이 없으면 되돌린다. 프로젝트·라벨 필터는 바꾸지 않는다. 공식 API가 없어 `client/web.ts`가 앱 DOM의 test ID를 읽는다(Paseo 0.22.3 소스 기준). 기본 사이드바 뷰만 지원.
- 프로젝트 없는 워크스페이스(`project: null`, Paseo 0.22)는 `client/workspace-project.ts`에서 "No project"로 묶는다.
- Idle 채팅 카드(Standard·Detailed) 오른쪽 아래에 **Archive**, **Delete** 버튼. 누르면 확인 창(Paseo `Modal`)을 띄우고 확인해야 실행한다. 결과는 토스트.
- Archive: `getPaseoClient(host).agents.ref(id).archive()`. 모든 호스트.
- Delete: SDK `PaseoApi`에 삭제가 없어(`deleteAgent`는 내부 `DaemonClientCore`에만 있음) 플러그인 서버 RPC `agent.delete`가 `paseo agent delete <UUID> --json`을 실행한다. 서버는 플러그인 호스트에서만 돌므로 **로컬 호스트 agent에만 Delete를 보인다**. 안전장치: 입력은 전체 UUID만(접두사 매칭 방지), 실행 직전 서버가 상태를 다시 읽어 `idle`이 아니면 거부(CLI delete는 실행 중이면 중단 후 삭제하기 때문). CLI 경로는 `PASEO_HOOK_CLI` → `paseo` → `~/.local/bin/paseo` 순.
- 서버 코드가 생겨 `@types/node` 추가, tsconfig `types`에 `node` 포함.
- **원격 삭제는 하지 않는다**(2026-12-05 결정): 원격 데몬 CLI 접속은 비밀번호가 필요(`AUTH_REQUIRED`)하고 비밀번호를 플러그인에 저장하지 않기로 함. 원격 agent는 Archive만.
- **터미널 Close**(같은 날 추가): 터미널 카드(Standard·Detailed) 오른쪽 아래 Close 버튼 → 확인 창 → `terminals.ref(id).kill()`. 로컬·원격 모두. 세 액션 모두 같은 확인 창 컴포넌트(`ConfirmAction`)를 쓴다.

### 5.4b Provider 서브에이전트 (2026-12-05 추가)

- Claude Code의 Task 서브에이전트처럼 provider가 한 Paseo agent 안에서 돌리는 서브에이전트(다른 보드의 "In session")는 Paseo agent가 아니라 그리드에 카드로 나오지 않는다. 결정: **부모 카드에 반영**한다(별도 카드는 하지 않음).
- 출처: `observeEvents(["agent.provider_subagents.update"])` 푸시 이벤트(upsert: id·부모·제목·상태 running/completed/failed/canceled, timeline: 서브에이전트 출력, remove). 호스트당 1구독을 그리드·사이드바가 공유. 목록 API(`listProviderSubagents`)는 SDK 내부 전용이라, 구독 이전에 시작된 서브에이전트는 다음 upsert나 출력 이벤트가 와야 보인다(출력이 오면 제목 없이 running으로 기록).
- 반영: 실행 중 서브에이전트가 있으면 부모를 **Running**으로 분류(Waiting·Error가 우선), 카드에 `N subagents` pill. 상태 칩·정렬·사이드바 Running 개수에 자동 반영.

### 5.4c 상태 애니메이션 (2026-12-05 추가)

- Running 링: 옅은 링 위로 호(arc)가 1.4초 주기로 회전. Waiting 링: 1.8초 주기로 투명도 펄스. 카드·사이드바 공통(`StatusRing motion`).
- 성능: 동작별 `Animated.Value` 하나를 플러그인 전체가 공유(링이 몇 개든 루프 2개), 쓰는 링이 없으면 정지, 네이티브에서는 native driver. 시스템 "동작 줄이기"가 켜져 있으면 재생하지 않는다. 카드 등장 효과 같은 장식 애니메이션은 넣지 않는다.
- 마우스 오버(웹·데스크톱): 테두리를 강조색 55%로, 배경을 surface2로. Waiting·Error 카드는 상태 색 배경을 6%→12%로. 누르는 동안은 강조색 12% 배경.

### 5.5 클릭

- 기본: `navigation.openWorkspace({ workspaceId, serverId: hostId })`.
- **`focusHost`는 넘기지 않는다.** 이 옵션은 사이드바를 목적지 호스트 하나로 좁히고 프로젝트·라벨 필터를 지운다. M0에서 클릭 후 사이드바의 다른 호스트가 꺼지는 문제로 확인됨(2026-12-05).
- agent 타일: 가능하면 `navigation.openAgent(...)`로 해당 agent 탭까지 연다(사용자 요구는 "워크스페이스 이동", agent 탭까지 여는 것은 그 상위 호환).
- terminal 타일: `openWorkspace` 후 `terminals.ref(ref).focus()` 시도. 실패해도 워크스페이스 이동은 유지.
- `navigation`이 없는 구버전 app이면 클릭 affordance를 숨긴다.

### 5.6 빈 상태 / 오류

- 세션 0개: "실행 중인 세션이 없습니다".
- 호스트 offline: 해당 탭 회색 + 툴팁 "offline".
- 타일 단위 오류(구독 실패, capture 실패): 본문에 한 줄 오류, 다음 주기에 자동 재시도.

## 6. 데이터 흐름

### 6.1 목록 (전 호스트)

```ts
const agents = useAgents({
  hosts: selectedHostIds,
  where: (a) => !a.background && a.status !== "closed",
  orderBy: attentionThenRecent,
});
const terminals = useTerminals({ hosts: selectedHostIds });
```

app 스토어 기반이라 별도 RPC·폴링이 필요 없다. 반환값은 `AgentRef`/`TerminalRef`이며 `hostId`를 포함한다.

### 6.2 "실행 중" 포함 규칙 (가정)

- Agent: `status ∈ { initializing, running, idle, error }` 이고 `background === false`. `closed`는 제외. 어떤 상태를 보일지는 5.3a 상태 토글로 사용자가 고른다(결정 2026-12-05).
- Terminal: 목록에 있는 모든 terminal. `isScript === true`(워크스페이스 스크립트)는 기본 포함, 필터로 끌 수 있다.

### 6.2a 승인 대기 데이터

플러그인 client store 스냅샷(`useAgent`)에는 `pendingPermissions`가 없다. 그리드가 열려 있고 앱이 활성일 때만, 선택한 호스트마다 `getPaseoClient(host).agents.list({ filter: { statuses }, page: { limit: 200 } })`를 **2초 간격**으로 읽어 `pendingPermissions`, `activeTurn.startedAt`, `attentionTimestamp`를 얻는다. 화면을 닫으면 멈춘다.

- Generative UI 답변 대기를 확인하기 위해 idle 세션의 최신 타임라인을 호스트당 한 번에 최대 4개씩 읽고, 세션 갱신 시각과 마지막 사용자 메시지 시각으로 결과를 캐시한다. `ui` 블록 또는 `render_ui` 카드에서 답변을 보내는 `Button`, `Form`, `Plan`, `Decision`을 감지한다. 사용자가 새 메시지를 보내면 이전 턴의 카드는 Waiting에서 빠진다.

- **`page.limit` 최대값은 200**이다. 500을 넘기면 데몬이 Zod 오류(`too_big`)로 거절한다. 초기 구현이 이 오류를 조용히 삼켜 Waiting이 전혀 잡히지 않았다(2026-12-05 수정). 200개 단위로 `nextCursor`를 따라 최대 5페이지(1,000개)까지 읽는다.
- Waiting 동작 실측 확인(2026-12-05): 승인 대기 중인 로컬 agent 2개가 목록 조회에 잡히고, 그리드 카드 Waiting·사이드바 주황 개수 모두 표시됨(사용자 확인). 진단용 임시 RPC는 제거했다.

### 6.2b 사이드바 항목 (2026-12-05 추가)

사이드바 "Session grid" 행 오른쪽에 better-paseo Tasks 행처럼 상태별 개수: Waiting(주황 빈 링), Running(파랑 채운 링), Finished(초록 점). 0이면 숨긴다. 개수를 누르면 `openScreen({ screenId: "grid", params: { status, at } })`로(`at`은 누를 때마다 바뀌어 같은 개수를 다시 눌러도 필터가 재적용됨) 그 상태만 필터된 그리드가 열린다. Running·Finished는 store 데이터라 즉시 반영된다. Waiting은 그리드와 **공유하는 단일 조회기**가 **2초 간격**으로 호스트마다 목록을 1회 읽어 반영한다(그리드·사이드바가 같이 떠 있어도 호스트당 2초에 1회, 앱이 백그라운드거나 구독자가 없으면 정지). 2026-12-05 better-paseo 대비 느리다는 피드백으로 10초에서 변경.

### 6.2c 허용 규칙 제안 (2026-12-24 추가)

Session stats의 **Allow rule suggestions**는 3회 이상 허용하고 사람이 거절한 적 없는 명령을 Claude Code 권한 규칙(`Bash(npm run *)`, `mcp__server__tool`)으로 보여준다. 복사만 제공하고 `settings.json`은 쓰지 않는다. 별도 RPC `stats.allow-rules`이며 선택한 기간과 무관하게 기록 전체를 본다.

- **명령은 저장하지 않는다.** 승인 기록에는 `toolUseId`만 더하고, 요청 시 저장된 타임라인에서 `callId`로 찾아 메모리에만 둔다. ID가 없는 옛 기록은 **답한 시각** 이후 30초 안에 처음 갱신된 Bash 호출과 짝짓는다. 저장된 `tool_call`의 시각은 요청이 아니라 마지막 갱신(완료) 시각이기 때문이다.
- **복합 명령은 전부 아니면 전무.** Claude Code는 하위 명령이 모두 허용돼야 묻지 않으므로, 한 부분이라도 해석이 불확실하거나 금지 목록에 있으면 그 명령에서는 아무 규칙도 만들지 않는다. `cd`와 Claude Code가 원래 묻지 않는 읽기 명령(`ls`, `cat` 등)은 건너뛴다.
- 요청 후 1초 안의 응답은 사람이 아니라 자동으로 처리된 것으로 보고 세지 않는다. 금지 목록은 `server/allow-rules.ts` 한 곳에 있고, 테스트는 `npm test`로 돌린다.

### 6.3 Agent 라이브 업데이트

- 타일이 **화면에 보일 때만** `getPaseoClient(hostId).agents.ref(id).timeline.subscribe(...)`.
- 마운트 시 `timeline.refetch({ direction: "tail", limit: 20 })`로 꼬리를 채우고, 이후 이벤트를 누적. 타일은 최근 약 20개만 보관.
- 재연결 후 `subscription_restored`를 받으면 마지막 cursor 이후를 `refetch({ direction: "after", cursor })`로 보충(문서상 live-only라서).
- 화면 밖으로 나가면 `unsubscribe()`. 헤더(상태·제목)는 `useAgent` 스냅샷이라 구독 없이도 갱신된다.

### 6.4 Terminal 라이브 업데이트 (폴링)

- 보이는 terminal 타일만 `capture({ start: -N, stripAnsi: true })` 폴링.
- 주기: 기본 **1000ms**, 앱이 백그라운드이거나 그리드 화면이 비활성이면 정지.
- 동시 요청 제한: 호스트당 in-flight 1개씩 순차(큐). 응답이 늦으면 다음 주기를 건너뛴다.
- 결과 `lines`가 직전과 같으면 리렌더하지 않는다.
- 주기는 설정으로 500~5000ms 조정.

### 6.5 성능 예산 (목표치, 미측정)

- 보이는 타일 최대 약 24개 가정. agent 구독 ≤ 24, terminal capture ≤ 24 req/s (1s 주기).
- 화면 밖 타일은 구독·폴링 0. `FlatList` 가상화(`/client/ui`의 `FlatList`)로 보이는 범위만 마운트.
- 스트리밍 텍스트 렌더는 타일당 100ms 단위로 throttle.

## 7. 알려진 한계와 결정

### 7.1 터미널은 폴링

공개 스트림 API가 없어 1s 주기 snapshot이다. 키 입력 단위의 부드러운 스트림은 아니다. 향후 Paseo가 `terminals.ref().observe` 같은 API를 공개하면 교체한다(어댑터 1곳으로 격리).

### 7.2 터미널 활동 시각 없음

`PluginTerminalSnapshot`에 `lastActivityAt`이 없다. 정렬에는 클라이언트가 관측한 "마지막으로 capture 내용이 바뀐 시각"을 쓰고, 처음엔 `createdAt`으로 대체한다.

### 7.3 터미널 속 Claude/Codex

요구사항("터미널에서 연 Claude·Codex도 보인다")은 **모든 terminal을 타일로 보여주는 것으로 충족**된다. 어떤 CLI가 돌고 있는지는 스냅샷에 정보가 없다(`title`, `isScript`만 있음). v1은 판별하지 않는다. v2 후보로 capture 내용 휴리스틱(배너·프롬프트 문자열)으로 provider 아이콘을 붙이는 것을 둔다. 휴리스틱이라 오판 가능.

### 7.3a 터미널 속 agent 상태 — 조사 결과 (2026-12-05)

- Paseo 데몬은 터미널마다 `activity { state: idle|working|attention, attentionReason: finished|needs_input, changedAt }`를 추적한다. 출처는 **agent 훅**: 데몬이 Claude Code(`~/.claude/settings.json`), Codex(`~/.codex/hooks.json`), OpenCode 설정에 `paseo hooks <agent> <event>` 훅을 설치하고, Paseo 터미널(`PASEO_TERMINAL_ID` 환경변수가 있는 셸)에서 그 CLI가 돌 때만 보고한다. Claude 이벤트: SessionStart·UserPromptSubmit·PreToolUse·PostToolUse·Stop·StopFailure·SessionEnd·Notification(유휴 프롬프트면 needs-input).
- **전제**: 데몬 설정 `enableTerminalAgentHooks`(기본 false). 켜면 데몬이 위 설정 파일들을 직접 고친다(끄면 자기 훅만 제거). 이 데몬은 현재 **꺼져 있음** → 지금은 터미널 activity가 전혀 없다.
- 플러그인에서 읽는 길:
  - `getPaseoClient(host).observeEvents(["terminal_attention_required"])` → `{ terminalId, reason: finished|needs_input, title, body }`. 구독 ID가 붙는 소유형 구독이라 앱 자체 구독과 공존한다(SDK 내부 background work도 같은 방식). **실수신은 미검증**(훅이 꺼져 있어 이벤트가 없음).
  - `working` 상태는 **읽을 수 없다**: SDK `terminals.list()`가 `activity`를 버리고(`parseTerminal`이 id·workspaceId·cwd·name만 반환), 플러그인 store 스냅샷에도 없다. Running 표시는 이벤트 이후 출력 변화나 화면 텍스트로 추정해야 한다.
- **구현·검증 (2026-12-05)**: 로컬 데몬 `daemon.enableTerminalAgentHooks: true`(config.json + `paseo reload`, `appliedPaths`로 확인) → `~/.claude/settings.json`, `~/.codex/hooks.json`에 훅 설치 확인. 플러그인은 호스트마다 `observeEvents(["terminal_attention_required"])`를 공유 구독(사이드바가 항상 구독해 그리드가 닫혀 있어도 이벤트 보존)하고, 터미널 카드에 Waiting(needs_input, 주황 테두리) / Finished(finished) 배지를 붙인다. 테스트 터미널에서 `UserPromptSubmit` → `Notification{notification_type:"idle_prompt"}` 훅을 발생시켜 카드가 Waiting으로 바뀌는 것을 사용자가 확인.
- 해제 규칙 두 가지:
  1. **열람**: 이벤트 이후 그 터미널 탭이 워크스페이스에서 포커스되면 해제(`client.workspaceLayout(workspaceId).subscribe` → `focusedTabId`의 탭 params에 terminalId 포함). 채팅의 "열어 보면 Finished 해제"와 같은 의미. 레이아웃 API가 플러그인 호스트의 워크스페이스만 다루므로 **로컬 터미널만** 해당.
  2. **출력 재개**: 이벤트 1.5초 뒤 화면 출력이 바뀌면(보이는 카드만 폴링) 다시 일하는 것으로 보고 해제. 원격 터미널은 이 규칙만 적용.
- 2026-12-05 실측: 테스트 터미널에서 `UserPromptSubmit` → `Stop` 훅 → 카드 Finished(초록) 표시, 카드를 눌러 터미널을 연 뒤 돌아오니 해제됨(사용자 확인).
- 한계: 데몬 규칙상 Claude `Notification`은 `idle_prompt`만 입력 대기다. **도구 승인 프롬프트(`permission_prompt`)는 입력 대기로 잡히지 않는다.** 이벤트는 구독 이전 것을 받을 수 없어 앱 시작 전 상태는 모른다. **개수·필터 반영(2026-12-05 결정·검증)**: 훅으로 받은 터미널 Waiting·Finished는 상태 칩 개수와 사이드바 개수에 더하고, 그 상태 칩을 고르면 해당 터미널 카드도 보인다. 화면 텍스트 추정도 개수·필터·정렬에 쓴다(같은 날 결정 변경). 추정값은 카드가 한 번 읽으면 화면 밖으로 나가도 유지되므로 스크롤로 개수가 흔들리지 않는다. 한 번도 그리드에 보인 적 없는 터미널은 추정값이 없고, 사이드바 개수도 그리드가 읽은 추정값만 안다. 상태 칩 "All" 개수 = 채팅(Idle 토글 반영) + 필터를 통과한 터미널 전체. 테스트 터미널로 사이드바·칩 개수 증가와 Waiting 필터 표시를 사용자 확인.
- 원격 호스트: 플러그인 설정 화면(Settings > Plugins > Session grid)의 호스트별 스위치가 `config.patch({ enableTerminalAgentHooks })`를 보낸다. 2026-12-05 원격(chad_RnD의 MacBook Pro)에서 스위치를 켜고, 설정 화면을 다시 열었을 때 원격 `config.get`이 ON을 반환함(사용자 확인). 원격 머신의 Claude/Codex 설정 파일에 훅이 실제로 설치됐는지와 원격 터미널 이벤트 수신은 미검증.
- **화면 텍스트 보완 (2026-12-05)**: 원격 터미널 실측에서 Claude의 선택지 질문 화면(`Enter to select · ↑/↓ to navigate · Esc to cancel`)이 훅으로 잡히지 않음(사용자 스크린샷). 훅 신호가 없을 때 보이는 터미널의 마지막 8줄에서 `Enter to select…Esc to cancel`·`Do you want to proceed/make this edit/create/allow`이면 Waiting, `esc to interrupt`면 Running으로 추정한다(`client/terminal-screen-state.ts`). Claude Code 영어 UI 문구에 의존하며, 문구가 바뀌면 추정이 꺼질 뿐 오판하지는 않도록 패턴을 좁게 뒀다. 화면 밖 카드는 읽지 않으므로 추정이 없다. 터미널은 밀도와 무관하게 보이면 폴링한다.
- 카드 표시 변경(같은 날): 프로젝트명은 프로젝트별 고유 색(12색 팔레트를 처음 본 순서대로 배정, 12개까지 겹치지 않음, 표시 이름 기준이라 같은 저장소는 호스트가 달라도 같은 색), 호스트명은 카드 오른쪽 아래.
- **agent 터미널 표시 (2026-12-05)**: 훅 신호가 한 번 왔거나 화면에 Claude Code 문구(`shift+tab to cycle`, `esc to interrupt`, `? for shortcuts`, `Enter to select…Esc to cancel`)가 보이면 그 터미널을 agent 터미널로 기억(앱 세션 동안 유지)하고, 오른쪽 위 종류 아이콘을 Claude 색 `Bot` 아이콘으로(로고는 어색하다는 피드백으로 교체), `Claude · terminal` pill(Claude 색)을 붙인다. 일반 터미널은 터미널 아이콘. Codex 등 다른 CLI의 화면 문구는 아직 판정하지 않는다(훅 신호가 오면 agent 터미널로는 표시되지만 로고는 Claude). 긴 셸 프롬프트 제목이 아이콘을 밀어내던 문제는 제목 `minWidth: 0`으로 수정.
- 대안(훅 없이): 서버 플러그인이 `~/.claude/projects/<cwd>/*.jsonl` 세션 기록을 읽는 방법. 승인 대기와 도구 실행 중을 구분하기 어려워 훅보다 열등.

### 7.4 원격 호스트 지연

원격 호스트의 timeline·capture는 1-hop 라우팅된다. M0 실측 원격 capture 7~9ms라 v1은 로컬과 같은 주기를 쓴다. 느린 원격(VPN 등)이 생기면 응답 시간 기반 백오프를 추가한다.

## 8. 플러그인 구성

```
paseo-grid-view/
  paseo-plugin.json        id: "grid-view", requirements.paseo: ">=0.19.1"
  OVERVIEW.md
  index.client.tsx         addScreen("grid") + addSidebarHeaderItem + addCommandCenterItem
  client/
    grid-screen.tsx        호스트 탭 + 필터 + FlatList
    host-tabs.tsx
    agent-tile.tsx         timeline 구독 + 미니 렌더
    terminal-tile.tsx      capture 폴링
    use-visible.ts         뷰포트 가시성 → 구독 on/off
    use-terminal-tail.ts   폴링 어댑터 (7.1 교체 지점)
    use-agent-tail.ts      구독 + 재연결 보충
  shared/
    settings.ts            defineSettings: 폴링 주기, idle 포함, 스크립트 포함
```

- server entry 없음(v1). 설정은 `useSettings` + `addSettingsScreen`.
- 크로스플랫폼 규칙 준수: React Native 원시 컴포넌트만, 색은 `theme.colors`, DOM 금지.

## 9. 마일스톤

| 단계 | 산출물 | 완료 기준 |
| --- | --- | --- |
| M0 스파이크 ✅ | 10장 Q1~Q3 검증 (2026-12-05) | Q1·Q2 확정, Q3 부분 확인 |
| M1 그리드 🔶 | 호스트 탭 + 상태 칩 + 밀도 토글 + 라이브 타일(보이는 것만 구독·폴링, 앱 백그라운드 시 정지) + 클릭 이동. M2·M3의 라이브 부분을 앞당겨 포함 | 코드·타입체크·설치 완료, 화면 확인 대기 |
| M2 Agent 라이브 | 타임라인 미니 렌더 + 가시 타일만 구독 | 실행 중 agent 텍스트가 타일에 흐름 |
| M3 Terminal 라이브 | capture 폴링 + 변경 시에만 렌더 | `claude` CLI를 연 터미널 출력이 1s 내 반영 |
| Git 배포 및 레지스트리 심사 | `hsleedevelop/paseo-session-grid` v1.1.0에 Lobby Rooms·Floors와 샘플 스크린샷 포함, v1.2.1에 Session stats 화면 추가(1.2.0은 git 설치 빌드 실패), v1.3.0에 직전 기간 대비·Heavy sessions·승인/턴 결과 분석 추가 (레지스트리 재제출 전) | [제출 #4560](https://github.com/getpaseo/plugins/issues/4560) · [심사 #4561](https://github.com/getpaseo/plugins/pull/4561) |
| M4 다듬기 | 설정 화면, 정렬·필터, 빈/오류 상태, 다크 테마·compact 점검 | 체크리스트 통과 |

## 10. 열린 질문 → M0 결과 (2026-12-05 실측)

측정 환경: app·daemon 0.19.1, 호스트 2개(로컬 "hslee’s MacBook Pro", 원격 "chad_RnD의 MacBook Pro"), 플러그인은 **로컬 daemon에만 설치**. 진단은 `client/spike/`, 결과는 `paseo plugin logs grid-view`의 `[spike]` 줄.

- **Q1. 원격 호스트 접근 → 됨.** 플러그인을 원격에 설치하지 않아도 동작한다.
  - `useHosts()` 2개 모두 online. `useAgents()` 로컬 15 / 원격 19, `useTerminals()` 로컬 2 / 원격 3. 한 번 호출로 전 호스트가 나온다.
  - `getPaseoClient(원격)` 정상. 원격 `timeline.refetch(tail 8)` 13~21ms, `terminals.list` 8~12ms, `capture(-8)` 7~9ms. 로컬은 0~2ms.
  - `usePaseo().agents.ref(AgentRef)`도 ref의 `hostId`로 자동 라우팅된다(원격 11~13ms).
  - `timeline.subscribe` 성립: 로컬 ready 0ms, 원격 ready 7~8ms. 실행 중인 로컬 agent 1개에서 15초 동안 이벤트 20개(`tool_call` 다수, `reasoning`, `assistant_message` 조각 106자). **원격 running agent의 이벤트 수신은 미검증**(측정 시점에 원격 running agent 없음).
- **Q2. AgentChat → 사용 불가.** 0.19.1 `@getpaseo/plugin`에 `AgentChat` export가 없다. 타일은 직접 만든 미니 렌더러로 간다(5.4).
- **Q3. terminal focus → 부분 확인.** 원격 터미널 타일 클릭 시 `openWorkspace` + `terminals.ref(ref).focus()`가 예외 없이 실행됨. 실제로 해당 터미널 탭이 열렸는지는 화면 확인 필요.
- ~~Q4~~ 결정됨: 상태별 토글(5.3a).

**구현에 반영한 관찰** (타입 정의 + Paseo 앱 번들 reducer 근거)

- `tool_call`은 `callId`와 `status`(running/completed/failed/canceled)를 가진다. Paseo 앱 reducer도 `turnId`+`callId`로 같은 호출을 찾아 갱신한다. 플러그인은 `callId` 기준으로 덮어쓴다.
- `assistant_message`·`reasoning`은 **조각(delta)** 이다. Paseo 앱 번들의 타임라인 reducer가 같은 `messageId`(reasoning은 같은 turn)의 마지막 항목 뒤에 `text`를 이어붙인다(0.19.1 app-dist에서 확인). 플러그인도 같은 규칙을 쓴다.

## 11. 검증 계획

- `npm run typecheck`, `npm test`, `paseo plugin reload grid-view`, `paseo plugin ls`에서 `running`.
- 로컬 + 원격 호스트 2개 환경에서: 탭 토글, 세션 수 뱃지, 타일 클릭 이동.
- agent 1개에 프롬프트를 보내 타일에서 스트리밍 확인. 터미널에서 `claude` 실행 후 타일 반영 확인.
- 넓은 창 / compact 창, 라이트 / 다크 테마.
- 클라이언트 감사: `rg -n "document\.|window\.|localStorage|navigator\.|<[a-z]+[ >]|className=|onClick=" client/` 결과 0건.

## 12. 대기 세션 처리와 무출력 표시 (1.6, 2026-12-24)

**카드에서 답하기**

- 도구 승인(`tool`)과 선택형 질문(`question`)만 카드에서 답한다. 플랜과 모드 변경은 허용하면 실행 모드까지 바뀌므로 세션을 열어 답한다.
- 카드에 전문이 보이는 60자 이하 ASCII 셸 명령이고 다른 필드(작업 폴더, 백그라운드 실행 등)가 없을 때만 카드에 Deny/Allow를 바로 둔다. 나머지는 Review에서 명령과 나머지 필드를 모두 보여 준 뒤 허용받는다.
- 바로 누르는 버튼은 나타나고 0.7초 뒤에 켜진다. 더블클릭이 다음 요청까지 허용하지 않게 하기 위해서다.
- 답변 창은 카드 목록 밖에 둔다. 목록 순서가 바뀌면 카드가 다시 만들어져 작성 중인 답이 사라지기 때문이다.
- `respondToPermission`은 거절된 응답을 알려 주지 않는다. 요청이 `pendingPermissions`에서 사라져야 성공으로 보고, 15초 안에 안 사라지면 오류를 띄우고 버튼을 되살린다. 다른 기기가 먼저 답했거나 요청이 취소된 경우와는 구분하지 못한다.
- 질문 답은 Paseo 앱과 같은 형식으로 질문 원문과 header 두 키에 모두 넣는다.

**다음 대기 세션 (`Mod+Shift+.`)**

- 온라인 호스트 전체에서 가장 오래 기다린 세션부터 열고, 끝에 닿으면 처음으로 돌아간다. 그리드 필터와 무관하다.
- 액션의 `run()`은 호스트 목록도 에이전트 이동도 쓸 수 없어 작은 화면을 거친다.
- 호스트마다 플러그인 사본이 따로 뜨고 단축키는 활성 호스트의 사본에서 실행되므로, 마지막 위치는 `globalThis`에 두고 함께 쓴다.
- background 세션은 카드가 없지만 승인을 기다리면 대기 수와 순회에 넣는다.

**무출력 표시**

- 실행 중인데 기준 시간(기본 10분, 끔/5/10/20/30, 기기별) 동안 `updatedAt`이 그대로면 `No output for 12m`와 실행 중인 도구를 표시한다. 상태는 Running 그대로다.
- 서브에이전트나 백그라운드 작업이 있으면 표시하지 않는다.
- `updatedAt`은 호스트 시계 기준이라, 바뀌는 것을 한 번이라도 본 뒤에는 이 기기에서 본 시각을 쓴다.

## 13. 세션 타임라인 (1.7, 2026-12-24)

Paseo 0.21에서 전역 History 화면이 없어져, 전체 호스트·프로젝트의 모든 세션을 시간순으로 보는 타임라인을 둔다. 진입은 그리드의 Timeline 칩과 Command Center다.

- **시간 기준은 `lastUserMessageAt`, 없으면 `createdAt`.** `updatedAt`은 보관할 때 보관 시각으로 바뀌므로(실측 172개 중 170개) 쓰지 않는다. 정렬·날짜 머리글·캘린더 개수가 모두 이 값 하나를 쓴다.
- 세션은 마지막 프롬프트 날짜에 **한 번만** 나온다. 여러 날 이어진 세션은 이전 날짜에 나오지 않고 시작일만 표시한다.
- 날짜는 기기 시간대로 계산한다.
- 호스트마다 `agents.list({ includeArchived, includeBackground })`를 200개씩 끝까지 읽는다(최대 50쪽). 페이지 사이에서 순서가 바뀌지 않도록 `created_at`으로 정렬해 받는다. 화면을 열 때, 앱으로 돌아올 때, Refresh를 누를 때, 그리고 세션의 상태 분류가 바뀔 때(시작·종료·주의 필요·생성·보관) 0.8초 뒤 다시 읽는다. 출력이 흐르는 동안에는 다시 읽지 않는다. 실패한 호스트는 이유를 화면에 표시한다.
- **목록은 새로 읽는 데 성공했을 때만 바뀐다**(`session-reader.ts`). 연결이 끊긴 호스트는 마지막 목록을 유지하고 끊겼다고 표시한다. 호스트가 online이 되면 앱의 활성 여부와 관계없이 읽는다. 있던 목록이 갑자기 비면 2초 뒤 한 번 더 읽어 확인한다. 1.7.2까지는 휴대폰에서 연결이 끊기면 목록이 사라지고, 비활성 상태에서 다시 붙으면 online인데 0개로 남았다.
- 보관되지 않은 세션의 상태는 그리드와 같은 판정(`agentStatusFilter`, 공용 2초 조회기)으로 덮어쓴다. 답변 카드 대기까지 두 화면이 일치한다.
- 줄 앞의 점은 상태 색이다(보관은 속 빈 회색). 실행 중이면 사이드바·그리드와 같은 회전 링, 답변 대기면 깜빡이는 링(`StatusRing`)이다. 상태 배지는 제목 바로 뒤에 붙는다. 오른쪽 끝에 두면 넓은 화면에서 제목과 멀어 함께 보기 어렵다. 프로젝트 색은 프로젝트 이름에만 쓴다.
- 프로젝트 이름 뒤에 워크스페이스 이름을 `프로젝트 › 워크스페이스`로 붙인다. 프로젝트·세션 제목과 같거나 `main`·`master`면 생략한다. 이름 없는 워크스페이스는 Paseo가 브랜치 이름으로 부르므로 작업 브랜치는 여기에 나온다. 모델·브랜치·subagent는 줄에 쓰지 않는다(검색과 필터로는 찾을 수 있다).
- 상태는 보관 여부를 먼저 본다. 보관된 세션에 남은 `requiresAttention`은 무시한다.
- 각 필터의 개수는 **자기 자신을 뺀** 나머지 필터를 적용한 값이다. 캘린더에서 고른 날짜는 기간 필터를 대신한다.
- 프로젝트 칩은 최근 세션 순(각 프로젝트에서 가장 늦은 시간 기준 값, 동률은 이름순)이고 상위 8개만 먼저 보인다. 개수와 같이 나머지 필터를 적용한 세션으로 계산한다. 1.7.4까지는 세션 개수 순이었다.
- 보관된 세션도 `navigation.openAgent`로 연다. 보관은 풀리지 않는다. 워크스페이스까지 보관됐으면 Paseo의 복원 화면이 나오고, 풀기 전에는 대화를 볼 수 없다.
- 폭이 760px보다 좁으면 캘린더와 프로젝트 필터를 버튼 뒤로 접는다.
- 타임라인은 별도 화면이 아니라 로비처럼 그리드 화면의 보기(`grid-preferences.timeline`)다. 그래서 다른 화면에 갔다 와도 유지된다. Command Center·Stats의 "Open/Show grid"와 사이드바 개수는 그리드로, "Open session timeline"은 타임라인으로 바꾼다.

## 14. 프로젝트 보기 (1.8, 2026-12-24)

프로젝트가 많을 때 프로젝트 단위로 훑고 들어가는 카드 목록이다. 타임라인처럼 그리드 화면의 보기(`grid-preferences.projects`)이고, 보기 전환은 `showView` 한 곳에서 정한다. 세션 카드와 섞지 않은 이유는 카드 단위가 달라 정렬과 상태 필터의 뜻이 모호해지기 때문이다.

- 데이터는 타임라인과 같은 세션 목록이다(`use-live-sessions.ts` 공용). 그래서 끊긴 호스트의 마지막 목록도 유지되고, 세션이 하나도 없는 프로젝트는 카드가 없다.
- 묶는 기준은 타임라인의 프로젝트 필터와 같은 **프로젝트 이름**이다. 이름이 같으면 다른 호스트나 다른 저장소라도 카드 하나가 된다.
- 백그라운드 세션은 뺀다. 카드의 세션 수(보관 포함)는 카드를 눌렀을 때 타임라인에 나오는 수와 같다.
- 정렬(1.8.1)은 확인이 필요한 프로젝트(대기·오류·미확인) 먼저가 기본이고, 최근 세션 순·이름순·세션 많은 순을 고를 수 있다.
- 필터(1.8.1)는 호스트, 마지막 프롬프트 기간, 상태(확인 필요·실행 중·보관되지 않은 세션 있음)다. 카드를 고를 뿐 카드 안의 숫자는 바꾸지 않는다. 필터 옆 개수는 자기 자신을 뺀 나머지 필터를 적용한 값이다. 상태·기간·정렬은 기기별로 저장한다(`projects-preferences`). 호스트는 그리드와 공용이다.
- 최근 항목은 워크스페이스당 하나씩 3개까지, 서브에이전트는 빼고 워크스페이스 이름으로 보여준다. 한 워크스페이스의 세션은 제목이 같은 경우가 많다(`/session-handoff resume …`).
- 최근 30일(타임라인의 30 days와 같은 날짜 규칙)에 세션이 없으면 Older projects로 접는다. 실행 중이거나 확인이 필요하면 접지 않고, 검색·상태·기간 필터를 쓰는 동안에는 접지 않는다.
- 카드를 누르면 타임라인의 필터 전체를 기본값 + 그 프로젝트(와 고른 호스트)로 바꾼다. 이전 필터가 남으면 카드가 센 세션이 숨기 때문이다. 바뀐 필터는 저장된다.

## 15. 핀보드 (1.9, 2026-12-26)

그리드·로비·타임라인에서 고른 세션(채팅과 터미널)만 모아 보는 보기다. 타임라인처럼 그리드 화면의 보기(`grid-preferences.pinboard`)이고, 진입은 각 화면의 Pinboard 칩과 Command Center다.

- **핀은 세션이 있는 호스트가 저장한다(1.15.0, `plugin-data/grid-view/pins.json`).** 그 호스트에 연결한 기기는 모두 같은 핀을 보고, 바뀌면 구독(`pins.watch`)으로 바로 받는다. 1.14까지는 기기별 설정에만 있어 Mac끼리 핀이 달랐다. 플러그인은 자기 호스트에만 물을 수 있으므로 캐시타임처럼 호스트마다 뜬 사본이 소스를 하나씩 내놓는다(`shared.hostPins`).
- 세션의 `metadata`에는 쓰지 않는다. 데몬이 `updatedAt`을 올리고 앱은 그 값을 마지막 활동 시각으로 쓴다(0.22.4 번들 확인). 핀만 눌러도 Recent 정렬과 카드 시각이 바뀌고 무출력 시간이 초기화된다. Paseo 사이드바의 워크스페이스 핀(`pinnedAt`)과는 별개다.
- 기기별 설정(`pinned-sessions`)은 사본으로 남는다. 끊긴 호스트의 핀을 알려 주고, 플러그인이 없거나 1.15 전인 호스트의 핀은 여기에만 있다. 호스트가 처음 답하면 기기에 있던 핀을 한 번 넘기고 `synced`에 적는다. 그 뒤로는 호스트가 기준이라, 다른 기기에서 뺀 핀이 되살아나지 않는다. 시각이 없던 옛 핀은 순서만 지켜 새 핀 뒤에 온다.
- 키는 채팅이 타임라인 행과 같은 `호스트/agent`, 터미널이 `호스트/terminal/id`다. 최근에 핀한 것이 앞에 온다.
- 호스트에는 세션 하나의 핀 여부만 보내므로 기기끼리 덮어쓰지 않는다. 호스트가 끊겨 있으면 저장하지 않고 알린다. 기기의 목록이나 호스트의 파일을 읽지 못하면 빈 목록으로 덮어쓰지 않도록 핀을 막는다.
- 핀보드는 그리드의 필터를 따르지 않고 밀도만 같이 쓴다. 그리드에서 걸어 둔 필터가 핀을 숨기지 않게 하기 위해서다. 살아 있는 세션은 그리드 카드 그대로, 보관됐거나 끊긴 호스트의 세션은 타임라인의 세션 목록에서 미리보기 없는 카드로 보여준다.
- 카드를 만들 수 없는 핀도 지우지 않는다. 끊긴 호스트나 실패한 읽기와 삭제를 구분할 수 없기 때문이다. 끊긴 호스트에 있으면 개수를 알린다.
- 타임라인의 핀은 줄 맨 앞에 둔다. 오른쪽 끝은 넓은 화면에서 제목과 멀다(13장의 상태 배지와 같은 이유).
- 로비 캐릭터에는 버튼을 늘 둘 자리가 없다. 웹·데스크톱은 hover나 키보드 포커스 때 핀이 나타나고, 길게 눌러도 된다(휴대폰은 길게 누르기). 핀 여부는 이름표의 📌로 표시한다. 캐릭터 위의 표시는 옆 이름표에 가려진다.
- 필터(1.9.1)는 호스트, 종류(채팅·터미널), 상태, 프로젝트이고 정렬은 최근 핀(기본)·상태·마지막 프롬프트·이름이다. 기기별로 저장하고(`pinboard-preferences`) 검색어는 저장하지 않는다. 개수는 다른 화면처럼 자기 자신을 뺀 나머지 필터를 적용한 값이다. 필터가 걸리면 제목 옆에 `3 of 7`로 숨은 핀이 있음을 알린다.
- 채팅의 상태·프로젝트·시간은 타임라인의 세션 목록에서, 터미널은 그리드와 같은 규칙(훅, 없으면 마지막 화면 판독)에서 읽는다. 터미널은 프롬프트 시각이 없어 Recent에서 맨 뒤다.
- 세션 화면과 사이드바(1.10.0): 채팅은 입력창 위 버튼(`addComposerPillItem`), 워크스페이스 줄은 핀한 세션 수(`addWorkspaceRowBadgeItem`)를 보여준다. 배지는 Paseo가 누르는 동작을 주지 않아 표시만 한다. 버튼은 이름 없이 아이콘만 두고 핀하면 속을 채운다. 배지의 핀 아이콘은 파란색이다(1.10.2). 보관된 세션은 앱의 세션 목록에 없어 세지 않는다. 플러그인이 설치된 호스트의 세션에만 나온다.
- Command Center 항목은 `workspace` 문맥이다. `agent` 문맥은 터미널에서 나오지 않는다. 단축키는 두지 않는다(1.10.1에서 뺌). 대상은 워크스페이스 레이아웃의 포커스된 탭이고, 채팅·터미널이 아니면 토스트로 알린다.
- 항목의 콜백은 `useSettings`를 쓸 수 없어 사이드바 항목이 대신 저장한다(`shared.pinTogglers`). **입력창 위 버튼에 맡기지 않는다.** Paseo는 숨은 탭을 다시 그리지 않고 남겨 두므로 낡은 목록으로 판단한다. 기기 사본의 동기화(`usePinSync`)도 같은 이유로 사이드바 항목과 그리드 화면만 한다. 사이드바 항목이 없으면(설정에서 끔) 저장만 하고 워크스페이스로 돌아오는 화면을 거친다.

## 16. 캐시타임 표시와 정렬 (1.11, 2026-12-27)

Claude 세션의 프롬프트 캐시가 몇 분 남았는지 그리드·핀보드 카드와 타임라인 줄에 보여주고, 적은 순·많은 순으로 정렬한다. 로비와 프로젝트 카드(세션이 아니라 프로젝트 단위)에는 넣지 않는다.

- **값의 출처는 hs-dev 모드가 쓰는 `<CLAUDE_CONFIG_DIR 또는 ~/.claude>/hs-dev/paseo-band/<session id>.json`이다.** Paseo에는 캐시 만료 시각이 없다. 모드가 요청마다 마지막 요청 시각과 TTL을 쓰므로 만료 시각은 둘의 합이다. 폴더가 없는 호스트만 연결되어 있으면 정렬 버튼도 숨긴다.
- 턴이 끝났는데 마지막 프롬프트가 파일보다 새것이면 모드가 멈춘 것으로 보고 표시하지 않는다(hs-dev-band 플러그인과 같은 규칙).
- **플러그인은 자기 호스트의 서버만 부를 수 있다.** 그래서 호스트마다 뜨는 사본이 각자 자기 호스트를 구독하고(`client.subscribe`), 결과를 `shared.cache`에 모아 화면이 합쳐 읽는다. 다른 호스트의 값은 그 호스트에도 모드와 이 버전이 있어야 나온다.
- 구독은 세 화면 중 하나가 열려 있고 앱이 활성일 때만 한다. 서버는 5초마다 읽고 바뀌었을 때만 보낸다. 호스트 시계가 달라도 맞도록 만료 시각이 아니라 남은 시간을 보낸다.
- 정렬은 원래 정렬 위에 얹는 별도 설정(`cacheSort`)이다. 캐시가 없거나 만료된 세션은 **두 방향 모두** 뒤에 원래 순서로 둔다. 많은 순을 단순히 뒤집으면 값이 없는 세션이 맨 앞에 온다.
- 비교는 분 단위 표시가 아니라 만료 시각으로 한다. 시간이 흘러도 순서가 흔들리지 않는다.
- 타임라인은 날짜별 목록이라 캐시가 살아 있는 세션만 맨 위 `Live prompt cache` 묶음으로 올린다. Clear filters와 프로젝트 카드로 여는 동작은 이 정렬을 바꾸지 않는다.
- **캐시 크기(1.12)는 Claude 대화 기록의 마지막 요청 토큰 수다**(input + cache read + cache creation). Paseo의 `lastUsage`는 런타임이 닫히면 없어지는데, 식어 가는 세션은 대부분 닫혀 있다. 기록 끝 256KB만 읽고 파일 크기가 그대로면 다시 읽지 않는다. 서브에이전트 요청은 캐시가 달라 빼고, 압축 직후에는 다음 요청까지 모름으로 둔다.
- `Cache: most to lose`(`loss`)는 만료 임박(노란색, TTL의 20% 미만) 세션을 먼저, 그 안과 나머지에서 각각 큰 것부터 놓는다. 시간과 크기를 곱한 점수를 쓰지 않은 이유는 순서를 화면의 색과 숫자로 설명할 수 있어야 하기 때문이다.
- **다음 만료 세션(`Mod+Shift+,`)**은 크기와 관계없이 만료가 빠른 순서로 연다. Next waiting과 같은 이유로 화면을 거치고, 모든 호스트의 답을 최대 4초 기다린다. 마지막 위치는 만료 시각이 아니라 세션 키로 찾는다. 남은 시간을 받아 계산한 만료 시각은 매번 몇 ms씩 달라 같은 세션이 다시 열릴 수 있다.
- 실행 중인 세션은 스스로 캐시를 갱신하고 서브에이전트는 부모가 이어 가므로 순서에서 뺀다.

## 17. 놓친 캐시 통계 (1.13, 2026-12-27)

Stats에 캐시가 만료된 뒤 이어 간 횟수와 다시 보낸 토큰을 보여준다. 캐시 관리가 실제로 이득인지 숫자로 판단하기 위해서다.

- **Claude 대화 기록에서 소급해 센다.** 요청마다 시각과 캐시 읽기·쓰기 토큰이 남아 있어 hs-dev 모드나 기록 시작 시점과 관계없이 과거까지 나온다.
- 놓친 캐시는 (1) 직전 요청과의 간격이 그 캐시의 TTL보다 길고 (2) 직전 요청 토큰의 절반 미만만 캐시에서 읽었을 때다. 다시 보낸 토큰은 직전 요청 토큰에서 읽은 양을 뺀 값이다. 실측(2026-12-27, 이 Mac의 전체 기록)에서 TTL을 넘긴 420건 중 410건이 실제로 사라져 있었다.
- 압축 직후와 모델 변경은 뺀다. 서브에이전트 요청도 캐시가 달라 뺀다.
- **TTL 안에 사라진 캐시는 세지 않는다.** 일찍 돌아온다고 막을 수 없고, 실제로 드물다(이 Mac의 전체 기록에서 13건, 만료는 151건). 확인된 원인은 세션이 다시 시작될 때 프롬프트 앞부분이 달라지는 것(`prefix_mismatch`, 10건)이다.
- **응답 하나에 모델이 여러 번 돌 수 있다(1.13.1).** advisor 같은 서버 도구를 쓰면 `usage`의 토큰은 실행들의 합이라 프롬프트가 두 배로 보인다. 캐시에 남은 크기는 `usage.iterations`의 마지막 `message`, 되읽은 양은 첫 `message`에서 읽는다. 1.13.0은 합계를 써서 205건을 "만료 전에 사라짐"으로 잘못 셌고, 그 직후 카드의 크기도 두 배로 보였다.
- `cache-misses.json`에는 `version`이 있다. 판정이 바뀌면 올린다. 옛 버전의 값은 기록을 다시 읽을 때까지 두고, 기록이 지워졌으면 그대로 쓴다.
- 달러로 환산하지 않는다. 모델별 요금표를 플러그인이 들고 있어야 하고, 구독 사용자에게는 실제 금액도 아니다.
- 대상은 Paseo 세션이고, 세션마다 지금 연결된 Claude 세션 ID의 기록을 읽는다. 읽은 결과는 `cache-misses.json`에 `agent/Claude 세션`별로 보관한다. Claude Code가 오래된 기록을 지워도 남고, `/clear`로 ID가 바뀌면 그 뒤로는 둘 다 센다.
- 데몬이 목록에 내주지 않는 보관 세션도 센다(1.14, 18장). 그 전에는 Claude 세션 312개 중 99개가 빠져 만료 123건으로 보였고, 넣은 뒤에는 전체 기록과 같은 151건이다(2026-12-27, 이 Mac의 세션 정보를 옮긴 임시 데몬에서 확인).
- 파일 크기가 바뀐 기록만 다시 읽는다. 실측 311개(1.3GB)를 처음 읽는 데 약 4초, 그 뒤로는 0.1초 미만이다. 기록이 없는 세션도 읽은 것으로 적어 둔다. 그러지 않으면 "처음 읽는 중"이 끝나지 않아 화면이 3초마다 다시 불러온다.

## 18. 제거된 프로젝트의 세션 (1.14, 2026-12-27)

Paseo에서 프로젝트를 제거하면 그 프로젝트의 세션이 `agents.list`에서 빠진다. 세션 파일은 남아 있고 ID로는 읽힌다. 그 세션을 타임라인·프로젝트·핀보드·Stats에 다시 넣는다.

- **원인(0.22.4 소스와 재현으로 확인).** 제거는 프로젝트 기록만 지우고, 워크스페이스는 없는 `projectId`를 계속 가리킨다. 데몬은 프로젝트를 찾지 못한 세션을 목록에서 뺀다. 같은 폴더를 다시 추가해도 새 ID가 생겨 돌아오지 않는다. 2026-12-27 이 Mac에서 빠진 115개가 모두 이 경우였다. 이미 알려진 문제다(getpaseo/paseo#7946).
- **찾는 방법.** 플러그인이 전에 본 세션 ID(`timeline-index`와 `session-projects.json`) 중 목록에 없는 것을 `agents.ref(id).refresh()`로 읽는다. 없는 세션이면 null이 와서 삭제된 세션과 구분된다. 약 330개 중 100개를 읽는 데 0.1초 미만이라 결과를 저장해 두지 않는다.
- `~/.paseo/agents`를 직접 읽으면 나머지도 찾지만 공개된 형식이 아니어서 쓰지 않는다. 그래서 플러그인이 한 번도 보지 못한 세션(이 Mac에서 21개)은 나오지 않는다.
- **프로젝트 이름은 목록에 있을 때 `session-projects.json`에 적어 둔다.** 제거된 뒤에는 알 방법이 없다. 1.14 전에 제거된 프로젝트는 폴더 이름으로 대신하므로, 워크트리 세션은 워크트리 폴더 이름으로 나온다.
- Stats에서는 이름이 같은 지금의 프로젝트에 합친다. 폴더를 다시 추가한 경우가 대부분이고, 타임라인도 이름으로 묶는다.
- 플러그인은 자기 호스트의 서버만 부를 수 있어 캐시타임(16장)처럼 호스트마다 뜨는 사본이 `shared.unlisted`에 읽는 함수를 올린다. 다른 호스트의 세션은 그 호스트에도 이 버전이 있어야 나온다. 읽기가 실패하거나 5초를 넘기면 마지막 결과를 쓴다.
- 이 세션을 누르면 Paseo가 "The project for this archived workspace no longer exists"를 보여주고 대화는 열리지 않는다. 앱의 제한이라 플러그인에서 바꿀 수 없다.
- 프로젝트 없이 만든 워크스페이스의 세션은 타임라인에는 나오지만 Stats의 프로젝트와 놓친 캐시에서는 빠진다. 플러그인 서버의 접속이 `projectless_workspaces`를 알리지 않아 목록과 ID 조회 모두 막힌다.
- Paseo가 목록을 고치면 목록에 있는 세션이 우선하므로 그대로 두어도 겹치지 않는다. 그때 이 장의 코드를 지운다.

## 19. 일반 문장으로 물은 질문 (1.18, 2026-12-30)

승인 대기와 GenUI 답변 양식만 Waiting이던 때에는 문장으로 물은 질문이 끝난 세션처럼 보였다. 턴이 끝나면 마지막 답변의 끝을 TypeSafe의 분류 모델 Jev에 보내 답이 필요한지 묻고, 필요하면 Waiting으로 보인다. 기존 규칙은 그대로이고 여기에 더한다.

- **기준 0.88은 모델 `jev-1.14.0`, 질문 문구, 답변 끝 1,500자를 함께 시험해 정했다.** 지난 답변 100개로 기준을 고르고 새 답변 50개로 확인했다. 정확도는 기존 규칙만 60%, 넓은 regex 84%, 기존 규칙과 Jev 98%(대기 22개를 모두 찾음, 오탐 1개)였다. 정답은 사용자가 아니라 Claude가 달았다. 모델, 문구, 길이 중 하나라도 바꾸면 다시 시험한다.
- 판정은 서버의 `agent.turn.after`에서 한다. 기기 수와 관계없이 턴마다 한 번만 보내고, 키가 데몬 밖으로 나가지 않는다. 완료된 턴만 묻고 background 세션은 묻지 않는다.
- 보내는 것은 그 턴의 마지막 메시지 끝 1,500자(코드 포인트)뿐이다. 로그에는 HTTP 상태나 오류 이름만 남긴다. 잘못된 헤더 오류의 메시지에는 키가 들어 있기 때문이다.
- 키가 없거나, 실패하거나, 3초를 넘기면 표시하지 않는다. 다시 묻지 않으므로 그 턴은 기존 규칙만 따른다.
- 대기로 판정된 세션 ID와 답변 시각만 `plugin-data/grid-view/reply-waits.json`에 둔다. 플러그인을 다시 불러와도 남는다. 세션의 `metadata`에 쓰지 않는 이유는 핀과 같다(15장).
- 다음 턴이 시작되면 지운다. 판정이 늦게 와서 이미 새 턴이 시작됐으면 버린다. 플러그인이 꺼져 있어 턴 시작을 놓친 경우를 위해 화면에서도 마지막 사용자 메시지보다 오래된 표시는 무시한다.
- 화면에는 핀처럼 구독(`reply-waits.watch`)으로 보내고, GenUI 대기와 같은 `awaitingReplySince`에 합친다. 상태 필터, 개수, 다음 대기 세션, 카드 문구가 함께 따른다. 타임라인·프로젝트·대시보드는 GenUI 대기와 마찬가지로 승인 대기만 Waiting으로 본다.
- 데몬이 다시 시작돼 닫힌 세션은 열 때까지 Waiting이 아니다. GenUI 대기도 같다.
- 확인(2026-12-30, 0.22.4 임시 데몬의 웹 화면): Claude와 Codex가 문장으로 물은 세션은 Waiting, 작업을 끝낸 세션은 Finished, 답을 보내면 Waiting이 풀림, 키가 없으면 GenUI 양식만 Waiting.

## 20. 정리 중 (1.20, 2027-01-01)

대시보드에서 **정리 요청**을 보낸 세션을 `닫을 것`에서 `정리 중`으로 옮긴다. 전에는 보관될 때까지 그대로 남아 같은 세션을 두 번 요청할 수 있었다.

- **요약의 `section`은 `close` 그대로 두고 화면에서만 나눈다.** 새 section을 만들면 일감 카드와 worktree 사용 여부 판정에서 빠진다.
- 보관된 세션은 목록에서 사라진다. 남은 것이 있어 닫지 않은 세션은 정리를 맡은 세션의 턴이 끝나면 `닫을 것`으로 돌려보낸다. 요약이 바뀌지 않아 다른 신호가 없기 때문이다.
- 턴이 끝났는지는 요청 전과 마지막 프롬프트 시각이 다르고 실행 중이 아닌지로 본다. 바쁠 때 보낸 요청은 줄을 서므로, 두 턴 사이에 잠깐 멈춘 것을 끝으로 보지 않도록 5초를 기다린다.
- Waiting도 끝난 것으로 본다. 정리를 마치고 남은 것을 묻는 답변이 Waiting이 되기 때문이다(19장). 그래서 정리 도중 승인을 기다리게 되면 `닫을 것`으로 먼저 돌아온다.
- 한 시간이 지나면 푼다. 호스트가 끊겨 끝을 볼 수 없는 경우를 위해서다.
- 표시는 요청한 앱의 메모리(`shared.cleanups`)에만 있다. 정리는 대개 몇 분 안에 끝나 저장하지 않았다. 앱을 다시 불러오면 `닫을 것`으로 보이고, 다른 기기와 채팅으로 직접 한 요청에는 나오지 않는다.
- 확인(2027-01-01, 0.23.2 임시 데몬의 웹 화면, 가짜 세션): 요청하면 이동, 그리드에 다녀와도 유지, 보관한 세션은 사라짐, 남긴 세션은 턴이 끝나고 약 5초 뒤 복귀, 바쁠 때 보낸 요청은 앞선 턴이 끝나도 유지.

## 21. 승인·답변 대기 섹션 (1.21, 2027-01-02)

승인이나 답을 기다리는 세션이 있는 일감을 `캐시가 사라지기 전에`에서 빼서 맨 위, `실행 중` 앞의 `승인·답변 대기`에 모은다. 없으면 섹션도 없다.

- **20장처럼 화면에서만 나눈다.** 보드의 section은 `now` 그대로여서 일감 묶기와 정렬이 바뀌지 않는다.
- 세션이 아니라 일감을 옮긴다. 같은 MR의 다른 세션도 카드와 함께 가고, 개수도 일감 수다.
- 오류로 멈춘 세션은 `캐시가 사라지기 전에`에 남는다.
- 대시보드 세션은 그리드의 상태를 따르므로(`withLiveStates`) 승인 대기뿐 아니라 GenUI 양식과 Jev가 판정한 질문도 들어온다.
- 접힘 상태의 키는 `approval`이다. `waiting`은 `기다리는 중` 묶음이 이미 쓴다.
- 확인(2027-01-02, 0.23.3 임시 데몬의 웹 화면, 가짜 세션): 승인 대기는 새 섹션에만 나옴, 카드와 목록, 전체 접기·펼치기, `기다리는 중`과 따로 접힘, 승인을 거절하면 섹션이 사라지고 세션은 제자리로 감. 오류와 여러 세션이 묶인 일감은 단위 테스트로만 확인했다.

## 22. 다른 세션을 알리는 알림에 대한 답변 (1.22, 2027-01-02)

스크립트가 봇 세션에 "다른 세션이 기다린다"고 알리면, 봇이 그 세션의 질문을 옮겨 적은 답변을 Jev가 봇의 질문으로 판정했다. 숨긴 세션도 Waiting이면 대시보드에 나오므로 같은 일이 두 번 보였다.

- 그 턴의 사용자 메시지가 모두 **한 줄 뒤에 목록만 있고 모든 항목이 `[제목](paseo://…/agent/…)` 링크인 형태면** 판정하지 않고 보내지도 않는다. 링크가 없는 항목이 섞이거나 사용자가 끼어든 턴은 전처럼 판정한다.
- 알림의 머리말을 설정으로 받지 않는다. 관리할 것이 늘고, 형태만으로 충분하다. 지난 기록에서 알림 88개 중 85개가 맞았고(나머지 3개는 형식이 다른 것), 링크가 든 다른 메시지 18개는 하나도 맞지 않았다.
- 숨긴 세션을 대시보드에서 빼는 방법은 봇이 직접 묻는 것까지 놓쳐 쓰지 않았다.
- 승인 창, 오류, GenUI 양식은 이 판정과 무관해 그대로 보인다.
- 한계: 봇이 알림을 전하면서 자기 질문을 덧붙이면 놓친다. 사용자가 같은 형태로 직접 쓴 메시지에 대한 질문도 놓친다.
- 확인(2027-01-02, 0.23.3 임시 데몬의 웹 화면, 실제 Jev, 모두 숨긴 세션): 같은 답변이 알림에 대한 것이면 Finished, 아니면 Waiting. 대화 중 질문, 링크 없는 알림 중의 질문, 알림 턴의 승인 창, 오류는 그대로 나옴.
- 링크 없는 알림의 실제 질문 하나("…확인할까요?")는 Jev 점수가 0.82~0.86이어서 이 규칙과 관계없이 Waiting이 되지 않는다. 기준을 바꾸려면 19장의 시험을 다시 해야 한다.

## 23. 마지막 응답 시각 (1.23, 2027-01-02)

대시보드의 세션마다 마지막 응답 시각을 호스트 이름 뒤, 캐시타임 앞에 `↙ 18:48`로 보인다. 오늘이 아니면 날짜를 붙인다(`↙ 1/1 20:58`). 정보가 많은 줄이라 "응답"이라는 글자 대신 받은 것을 뜻하는 화살표를 앞에 두고, 글자는 스크린 리더용 이름에만 둔다. 리턴 키 모양은 뒤에 와야 자연스러운데, 그러면 캐시타임의 눈송이와 붙어 어느 값의 아이콘인지 헷갈린다.

- 같은 줄의 `중요`, `안 읽음`, `요약이 오래됨` 배지도 깃발, 편지, 시계 달린 문서 아이콘으로 바꿨다. 오류 표시(`CircleAlert`)와 겹치는 모양은 피했다. 승인·답변 대기, 오류, 실행 중은 바로 처리할 상태라 글자로 둔다.
- **시각은 대화 기록의 마지막 응답 메시지에서 읽는다.** `updatedAt`과 `lastActivityAt`은 런타임이 멈출 때도 움직인다. 이 Mac의 열린 세션 17개에서 닫힌 세션은 응답보다 한 시간에서 하루 넘게 늦은 값이 많았다. `attentionTimestamp`는 세션을 열면 지워진다.
- `turns.jsonl`의 턴 종료 시각은 쓰지 않는다. 플러그인이 꺼져 있던 턴이 없고, 다른 호스트는 플러그인을 업데이트해야 나온다. 대화 기록은 화면 쪽에서 바로 읽어 호스트의 플러그인 버전과 무관하다.
- 기록 끝 40개를 읽고, 없으면 200개까지 거슬러 간다. 그래도 없으면 표시하지 않는다. 마지막 지시 시각으로 대신하지 않는다.
- `updatedAt`이 바뀔 때만 다시 읽고 한 번에 네 개까지만 읽는다. 화면에 나온 세션만 읽으므로 접힌 섹션은 읽지 않는다.
- 실행 중인 세션에는 표시하지 않는다. 턴 중간에 읽은 값은 곧 틀린다.
- 확인(2027-01-02, 0.23.3 임시 데몬의 웹 화면): 가짜 세션 5개(오늘, 어제, 응답 뒤 도구 호출 60개, 응답 없음 포함)와 실제 응답 한 번. 카드, 목록, 닫을 것, 좁은 화면, 응답이 끝나면 갱신, 세션이 닫힌 뒤에도 같은 시각.

## 24. Panorama의 Snapshot (2027-01-02)

프로젝트 하나를 한 판에서 떠올리게 하는 화면이다. 전체 계획은 Blueprint·Roadmap·Snapshot 세 탭이고 지금은 Snapshot만 있다. 탭이 하나뿐이라 탭 줄은 그리지 않는다. 새 RPC나 서버 코드 없이 요약 파일(`notes.json`)만 쓴다.

- Projects 카드의 **Open Panorama**로 들어간다. 카드 자체는 전처럼 타임라인을 연다. 버튼 안에 버튼을 둘 수 없어 카드의 누르는 영역 아래에 따로 둔다. 요약이 있는 열린 세션이 없는 프로젝트에는 없다.
- 보기는 `grid-preferences.panorama`에 프로젝트 이름으로 저장하고, 전환은 다른 보기처럼 `showView`가 정한다.
- **세션을 프로젝트에 넣는 기준은 저장소다.** 세션이 맡은 MR의 저장소, 없으면 폴더의 원격, 그것도 없으면(worktree가 지워진 경우) Paseo 프로젝트 이름이다. 다른 저장소의 폴더에서 이 프로젝트의 MR을 다루는 세션이 실제로 있다. 아무 프로젝트도 쓰지 않는 저장소의 MR이면 폴더의 원격을 따른다. 그러지 않으면 어느 Panorama에도 나오지 않는다.
- 그래서 카드의 세션 수(프로젝트 이름 기준)와 Panorama의 일감 수는 다를 수 있다.
- **일감 묶기는 `buildThreads`를 모든 프로젝트의 보드로 돌린 뒤 거른다.** 먼저 거르면 다른 프로젝트를 기다리는 관계가 사라진다.
- **화살표는 요약에 적힌 관계(`after`)에만 그린다.** 같은 일감의 나머지 세션은 화살표 없이 나란히 둔다. 같은 줄에 없는 일을 기다리면 `그다음`이 아니라 `기다리는 중`이다. 실행 중인 세션만 맡은 MR을 기다리는 세션도 줄이 따로여서 그렇게 보인다.
- 충돌은 그 일감의 MR을 가리키는 폴더의 상태만 쓴다. 폴더가 다른 MR의 브랜치에 있는 세션이 있다. 충돌은 MR마다 상자 하나에만 표시하고, 승인 대기와 오류는 충돌보다 먼저 보인다. 머리글의 개수에서 다른 프로젝트의 세션은 뺀다.
- **여기서 다시 시작**은 대시보드 순서에서 첫 번째로 직접 할 수 있는 일이다. 기다리기만 하는 일은 건너뛰고, 요약이 오래된 세션은 다른 것이 없을 때만 쓴다. 새로 요약하지 않는다.
- 줄의 순서는 대시보드와 같다: 승인·답변 대기, 실행 중, 급한 것, 답할 것, 직접 할 것, 기다리는 중, 멈춘 것. 닫을 세션과 요약 전 세션은 아래에 이름만 둔다.
- 기한은 요약에 따로 칸이 없어 보이지 않는다. 줄 이름도 시안처럼 주제로 묶지 않고 MR 제목이나 세션 이름을 쓴다.
- 확인(2027-01-02, 0.23.3 임시 데몬의 웹 화면, 실제 요약 파일의 사본과 두 Mac의 세션 정보를 옮긴 세션 42개): 두 프로젝트의 일감 8개와 6개가 요약과 맞음, 새로고침 뒤에도 유지, 상자를 누르면 세션이 열림, 카드는 타임라인을 엶, 대시보드는 그대로, 390px 폭, 라이트·다크. 여러 세션이 묶인 줄과 다른 프로젝트의 세션은 사본에 시험용 관계를 넣어 보았고, 되돌리면 화면도 바로 돌아왔다. 세션이 모두 한 호스트에 있었고 실행 중·승인 대기·오류는 단위 테스트로만 확인했다.

## 25. Panorama의 Blueprint·Roadmap·Create Panorama (1.24, 2027-01-02)

Panorama에 세 탭을 모두 둔다. 처음 열면 Snapshot이고 내용은 §24 그대로다. 머리글은 세 탭이 함께 쓴다: 한 줄 목표, 지금 단계, Draft, Needs review, 어느 Mac의 자료인지, 확인한 날짜(Snapshot에서는 요약 시각).

- **읽는 파일**은 프로젝트 폴더의 `docs/intent.md`, `docs/roadmap.md`, 로드맵이 적은 플랜, `docs/decisions.md`, `docs/adr/`, `adr/`뿐이다. 세션의 폴더가 아니라 Paseo 프로젝트의 폴더를 읽는다. 커밋하지 않은 문서는 worktree에 없기 때문이다. 앱은 경로가 아니라 프로젝트를 보내고, 플랜은 프로젝트 안의 `.md`만 읽는다(링크를 따라간 실제 위치로 확인). 200KB가 넘으면 읽지 않고 이름만 보인다.
- **앱에는 화면에 보일 글과 체크박스 개수만 보낸다.** 메모리에만 두고 다른 Mac에 저장하지 않는다. 원격 주소의 계정 정보는 지운다.
- 문서 형식은 `server/panorama-draft.ts`의 두 템플릿이고, 읽는 쪽은 `server/panorama-docs.ts`다. 제목은 조금 달라도 읽는다(`왜 지금`, `목표 (1차)`, `1차에서 하지 않는 것`). 비어 있거나 없는 칸은 `작성 필요`로 보이고 다른 칸에서 지어내지 않는다.
- **진행률은 단계에 연결된 플랜의 체크박스를 모두 더한 것**이다. 코드 블록 안은 세지 않는다. 없는 플랜은 `파일 없음`으로 보이고 진행률에서 빠진다. 체크박스가 없으면 0%가 아니라 막대를 그리지 않는다. 단계의 상태는 제목에 적힌 것만 쓰고 진행률로 바꾸지 않는다. 상태가 적힌 단계가 있으면 상태도 번호도 칸도 없이 글만 있는 절은 메모로 보고 뺀다.
- **최근 결정**은 날짜순 5개다. `이유:`나 `근거:` 뒤의 문장을 이유로 쓰고, 없으면 첫 문단을 쓴다. 하네스가 만든 `docs/decisions.md`에는 팀 운영 규칙이 들어 있어, 그런 저장소에서는 제품 결정이 아니라 그 규칙이 보인다.
- **Needs review**는 `roadmap.md`의 `확인` 날짜가 30일을 넘었을 때만 보인다. 내용은 비교하지 않는다.
- **여러 Mac에 같은 저장소가 있으면** 문서가 있는 쪽, 그다음 마지막 커밋이 최신인 쪽을 보인다. 문서를 먼저 보는 이유는 회사 저장소의 문서가 커밋되지 않고 한 Mac에만 있기 때문이다. 저장소의 일부인 프로젝트와 Git이 없는 폴더는 이름으로 찾는다. Create Panorama도 같은 기준으로 Mac을 고른다.
- **Create Panorama**는 프로젝트 폴더에서 세션을 연다. provider와 model은 그 프로젝트의 마지막 세션, 없으면 그 Mac의 마지막 세션을 따른다. 권한 mode는 따르지 않고 provider의 기본값을 쓴다. 다른 세션의 mode에는 승인을 모두 건너뛰거나 쓰지 못하는 것이 있다. 세션에는 `grid-view.panorama` 라벨이 붙고, 열려 있는 동안 단추가 **Open Draft Session**으로 바뀐다. 두 번 눌러도 하나만 열린다. 아직 문서를 읽지 못한 Mac이 있으면 그 이름을 보이고 한 번 더 눌러야 열린다. 커밋하지 않은 문서가 그쪽에 있을 수 있다.
- **커밋 여부는 세션이 묻는다.** 저장소나 조직 이름을 코드에 두지 않는다. 회사 저장소이거나 확실하지 않으면 쓰기 전에 `.git/info/exclude`에 넣고, 개인 저장소로 확인받으면 그 줄을 지우고 커밋한다. 이것과 "있는 파일은 고치지 않는다"는 세션에 주는 지시이며 플러그인이 강제하지 않는다.
- 카드에는 단추가 하나다. 요약이 있는 세션이나 문서가 있으면 Open Panorama, 둘 다 없으면 Create Panorama다. 요약만 있는 프로젝트는 빈 Blueprint와 Roadmap 탭에 Create Panorama가 있다.
- 플랜과 원본 문서를 누르면 그 프로젝트의 열린 워크스페이스에서 파일이 열린다. 열린 워크스페이스가 없으면 이름만 보인다. 웹 주소가 아닌 원본도 이름만 보인다.
- 문서는 화면이 열려 있는 동안 15초마다 다시 읽는다. Update 단추와 Review roadmap은 다음 단계다.
- 확인(2027-01-02, 0.23.3 임시 데몬 2개의 웹 화면, 시험용 저장소 3개): Create Panorama를 연달아 두 번 눌러 세션 하나, 초안 두 파일과 exclude, Draft 표시, 답변 뒤 `확인` 날짜와 커밋, Draft가 사라짐, 체크박스를 바꾸면 2/5에서 3/5로 바뀜, 플랜이 파일로 열림(원본 단추는 같은 코드지만 눌러서 열리는 것은 보지 못했다), 없는 플랜과 Needs review, 문서가 없는 프로젝트의 빈 탭, 넓은 폭과 390px, 라이트·다크. 데몬 두 개를 두 Mac으로 삼아, 주소 형식이 다른 같은 저장소에서 커밋이 더 최신이어도 문서가 없는 쪽은 밀리는 것, 다른 데몬의 프로젝트에 세션이 열리는 것, 문서를 못 읽은 Mac의 이름이 보이고 한 번 더 누르게 하는 것도 보았다. 근거가 없는 저장소에서는 모든 칸이 빈 초안이 나왔다. 실제 두 Mac과 휴대폰 앱에서는 확인하지 않았다.
