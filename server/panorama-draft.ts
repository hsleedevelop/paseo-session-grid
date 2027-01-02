import { PANORAMA_LABEL } from "../shared/panorama.ts";

/** What the screen reads from the two documents; `panorama-docs.ts` has to understand them. */
export const INTENT_TEMPLATE = `# <프로젝트 이름>: 왜 만드는가

상태: 초안

## 한 줄

## 왜

## 목표

## 성공의 모습

## 하지 않을 것
`;

export const ROADMAP_TEMPLATE = `# Roadmap

원본: 이 문서
상태: 초안

## 1. <단계 이름> — 끝남
끝나는 조건:
플랜:

## 2. <단계 이름> — 진행 중
끝나는 조건:
플랜:

## 3. <단계 이름> — 예정
끝나는 조건:
플랜:
`;

/** What the new session is asked to do. */
export const draftPrompt = (root: string): string => `이 프로젝트의 Panorama 초안을 만들어 주십시오. Panorama는 프로젝트 하나를 한 화면에서 떠올리게 하는 Session Grid의 화면이고, \`docs/intent.md\`와 \`docs/roadmap.md\`를 읽어 보여 줍니다.

## 지킬 것

- **이미 있는 파일은 고치지 않습니다.** 두 파일 중 없는 것만 만듭니다. 둘 다 있으면 아무것도 쓰지 말고 알려 주십시오.
- \`${root}\`에 바로 씁니다. 화면이 이 폴더를 읽으므로 worktree를 만들거나 브랜치를 바꾸지 않습니다.
- **근거가 없는 칸은 추측해 채우지 않습니다.** 비워 두고 사용자에게 묻습니다. 비운 칸은 화면에 작성 필요로 보입니다.
- push하지 않습니다.

## 순서

1. README, 스펙, 플랜, 결정 문서(\`docs/decisions.md\`, \`adr/\`)와 최근 커밋을 읽습니다.
2. 커밋해도 되는 저장소인지 원격 주소와 문서로 판단합니다. 회사나 팀의 저장소이거나 확실하지 않으면 **쓰기 전에** 새로 만들 파일의 경로를 \`git rev-parse --git-path info/exclude\`가 알려 주는 파일에 더해 커밋되지 않게 합니다. 경로는 \`git rev-parse --show-toplevel\` 폴더를 기준으로 \`/\`부터 적고(이 프로젝트가 저장소의 하위 폴더일 수 있습니다), \`git check-ignore\`로 두 파일이 걸리는지 확인합니다. 이 파일에는 줄을 더하기만 합니다. Git 저장소가 아니면 건너뜁니다.
3. 아래 형식 그대로 초안을 씁니다. 제목 줄과 \`이름:\` 줄의 이름은 화면이 읽으므로 바꾸지 않습니다.
4. 무엇을 어디에서 가져왔는지 짧게 보고하고, 비워 둔 칸과 저장소가 개인 것인지 회사 것인지를 한 번에 묻습니다. 여기서 멈추고 답을 기다립니다.
5. 답을 반영합니다. 사용자가 내용을 확인하면 두 파일의 \`상태: 초안\` 줄을 \`확인: YYYY-MM-DD\`(확인받은 날)로 바꿉니다. 확인받기 전에는 바꾸지 않습니다.
6. 사용자가 개인 저장소라고 확인했으면, 더한 exclude 줄을 지우고 새로 만든 파일만 커밋합니다. 회사 저장소는 커밋하지 않습니다.

## docs/intent.md

\`\`\`markdown
${INTENT_TEMPLATE}\`\`\`

- \`한 줄\`은 목표를 한 문장으로 적습니다. 화면 머리글에 나옵니다.

## docs/roadmap.md

\`\`\`markdown
${ROADMAP_TEMPLATE}\`\`\`

- 플랜을 그대로 옮기지 말고 단계 3~7개로 묶어 연결합니다. 단계의 수와 상태는 프로젝트에 맞춥니다.
- 상태는 \`끝남\`, \`진행 중\`, \`예정\` 중 하나입니다.
- \`플랜:\`에는 체크박스가 있는 이 저장소의 \`.md\` 파일을 저장소 기준 경로로 적고, 여러 개면 쉼표로 나눕니다. 화면이 체크박스를 세어 진행률을 보여 줍니다. 연결할 플랜이 없으면 비웁니다.
- \`원본:\`에는 외부 로드맵이나 Jira의 주소를 적습니다. 없으면 \`이 문서\`로 둡니다.
`;

interface ListedAgent {
  id: string;
  provider: string;
  model: string | null;
  thinkingOptionId?: string | null;
}

interface ListOptions {
  filter: { projectKeys?: string[]; labels?: Record<string, string>; excludeSubagents?: boolean; includeArchived?: boolean };
  sort: { key: "updated_at"; direction: "desc" }[];
  page: { limit: number };
}

interface CreateOptions {
  config: { provider: string; thinkingOptionId?: string };
  cwd: string;
  title: string;
  prompt: string;
  labels: Record<string, string>;
}

/** The part of the Paseo SDK this needs. */
export interface DraftPaseo {
  agents: {
    list(options: ListOptions): Promise<{ entries: { agent: ListedAgent }[] }>;
    create(options: CreateOptions): Promise<{ id: string }>;
  };
}

export interface DraftProject {
  projectId: string;
  projectRootPath: string;
}

/** Opens the session that drafts a project's documents, one per project at a time. */
export function createDrafter() {
  const opening = new Map<string, Promise<{ agentId: string }>>();

  async function open(paseo: DraftPaseo, { projectId, projectRootPath }: DraftProject): Promise<{ agentId: string }> {
    const latest = async (filter: ListOptions["filter"]) =>
      (await paseo.agents.list({ filter, sort: [{ key: "updated_at", direction: "desc" }], page: { limit: 1 } })).entries[0]?.agent;
    // The daemon compares `projectKeys` with the project's id, not with its `projectKey`.
    const drafting = await latest({ projectKeys: [projectId], labels: { [PANORAMA_LABEL]: "draft" } });
    if (drafting) return { agentId: drafting.id };
    const before = { excludeSubagents: true, includeArchived: true };
    const last = (await latest({ ...before, projectKeys: [projectId] })) ?? (await latest(before));
    const { id } = await paseo.agents.create({
      config: {
        provider: !last ? "claude" : last.model ? `${last.provider}/${last.model}` : last.provider,
        // No mode: another session's could skip every approval here, or not be able to write.
        ...(last?.thinkingOptionId ? { thinkingOptionId: last.thinkingOptionId } : {}),
      },
      cwd: projectRootPath,
      title: "Create Panorama",
      prompt: draftPrompt(projectRootPath),
      labels: { [PANORAMA_LABEL]: "draft" },
    });
    return { agentId: id };
  }

  return (paseo: DraftPaseo, project: DraftProject): Promise<{ agentId: string }> => {
    const running = opening.get(project.projectId);
    if (running) return running;
    const result = open(paseo, project).finally(() => opening.delete(project.projectId));
    opening.set(project.projectId, result);
    return result;
  };
}
