import type { PluginTheme } from "@getpaseo/plugin";
import { getPaseoClient, type AgentRef } from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { PixelRatio, Pressable, Text, View } from "react-native";
import { withAlpha } from "./palette";
import { buildAnswers, EMPTY_ANSWER, isAnswered, parseQuestions, type Answer, type Question } from "./question-form";
import { liveKey, refreshHosts, type AgentLiveMap, type PendingPermission, type PermissionRequest } from "./use-host-agents";

type Response = Parameters<ReturnType<ReturnType<typeof getPaseoClient>["agents"]["ref"]>["respondToPermission"]>[0]["response"];
interface Choice {
  label: string;
  allow: boolean;
  response: Response;
}

const CONFIRM_MS = 15_000;
const CONFIRM_POLL_MS = 400;

/** Sends an answer and waits until the request is gone: the daemon does not report a refused one. */
async function answer(agent: AgentRef, requestId: string, response: Response): Promise<void> {
  const ref = getPaseoClient(agent.hostId).agents.ref(agent.id);
  await ref.respondToPermission({ requestId, response });
  const deadline = Date.now() + CONFIRM_MS;
  while (Date.now() < deadline) {
    const current = await ref.refresh();
    if (!current) throw new Error("The session is gone, so the answer may not have reached it.");
    if (!current.agent.pendingPermissions.some((request) => request.id === requestId)) return;
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_POLL_MS));
  }
  throw new Error("The session did not take the answer. Open it to answer there.");
}

function toolChoices(request: PermissionRequest): Choice[] {
  if (!request.actions?.length) {
    return [
      { label: "Deny", allow: false, response: { behavior: "deny", message: "Denied by user" } },
      { label: "Allow", allow: true, response: { behavior: "allow" } },
    ];
  }
  return request.actions.map(({ id, label, behavior }) =>
    behavior === "allow"
      ? { label, allow: true, response: { behavior, selectedActionId: id } }
      : { label, allow: false, response: { behavior, selectedActionId: id, message: "Denied by user" } },
  );
}

/** What the request asks for: a shell command by itself, and every other field besides it. */
function requestParts(request: PermissionRequest): { command: string | null; rest: Record<string, unknown> } {
  const detail = request.detail as { type?: string; command?: unknown; cwd?: unknown } | undefined;
  const { command: inputCommand, ...rest } = request.input ?? {};
  const command = (detail?.type === "shell" ? detail.command : undefined) ?? inputCommand;
  if (detail?.cwd !== undefined && rest.cwd === undefined) rest.cwd = detail.cwd;
  if (typeof command === "string") return { command, rest };
  return { command: null, rest: request.input ? { ...request.input } : ((request.detail ?? {}) as Record<string, unknown>) };
}

/** Bash fields that do not change what runs; any other field needs Review. */
const HARMLESS_FIELDS = new Set(["description", "timeout"]);

/** The card shows this request whole: a short plain shell command, and nothing else to know. */
function fitsCard({ request, target }: PendingPermission): boolean {
  const { command, rest } = requestParts(request);
  return (
    request.kind === "tool" &&
    request.detail?.type === "shell" &&
    command !== null &&
    // The card collapses whitespace, so compare with what it really shows.
    command === target &&
    // Wide characters and enlarged text would be cut off after three lines.
    /^[\x20-\x7e]{1,60}$/.test(command) &&
    PixelRatio.getFontScale() <= 1 &&
    !request.description &&
    !request.actions?.length &&
    Object.keys(rest).every((field) => HARMLESS_FIELDS.has(field))
  );
}

function CardButton({ theme, icon, label, color, disabled, onPress }: {
  theme: PluginTheme; icon: string; label: string; color?: string; disabled: boolean; onPress: () => void;
}) {
  const tint = color ?? theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 7,
        paddingVertical: 3,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: withAlpha(tint, 0.5),
        backgroundColor: pressed || hovered ? withAlpha(tint, 0.16) : "transparent",
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Icon name={icon} size={12} color={tint} />
      <Text style={{ color: tint, fontSize: 11 }}>{label}</Text>
    </Pressable>
  );
}

function ModalButton({ theme, label, primary, disabled, onPress }: {
  theme: PluginTheme; label: string; primary: boolean; disabled: boolean; onPress: () => void;
}) {
  const { colors } = theme;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={{
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: primary ? colors.accent : colors.border,
        backgroundColor: primary ? colors.accent : "transparent",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: primary ? colors.accentForeground : colors.foreground, fontWeight: primary ? "600" : "400" }}>{label}</Text>
    </Pressable>
  );
}

function QuestionField({ theme, question, answer: value, onChange }: {
  theme: PluginTheme; question: Question; answer: Answer; onChange: (change: (answer: Answer) => Answer) => void;
}) {
  const { colors } = theme;
  const toggle = (index: number) =>
    onChange(({ selected, text }) => {
      const on = selected.includes(index);
      if (!question.multiSelect) return { selected: on ? [] : [index], text: "" };
      return { text, selected: on ? selected.filter((item) => item !== index) : [...selected, index].sort((a, b) => a - b) };
    });
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: colors.foreground, fontSize: 14, lineHeight: 20, fontWeight: "600" }}>{question.question}</Text>
      {question.options.map((option, index) => {
        const on = value.selected.includes(index);
        return (
          <Pressable
            key={index}
            accessibilityRole={question.multiSelect ? "checkbox" : "radio"}
            aria-checked={on}
            accessibilityLabel={option.label}
            onPress={() => toggle(index)}
            style={{
              gap: 2,
              padding: 10,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: on ? colors.accent : colors.border,
              backgroundColor: on ? withAlpha(colors.accent, 0.12) : colors.surface1,
            }}
          >
            <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>{option.label}</Text>
            {option.description ? <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{option.description}</Text> : null}
            {on && option.preview ? <Text style={{ color: colors.foreground, fontSize: 11, fontFamily: "monospace" }}>{option.preview}</Text> : null}
          </Pressable>
        );
      })}
      {question.allowText ? (
        <TextInput
          value={value.text}
          // A typed answer replaces a single choice, so the choice is cleared where it can be seen.
          onChangeText={(text) => onChange(({ selected }) => ({ selected: question.multiSelect || text === "" ? selected : [], text }))}
          placeholder={question.placeholder ?? (question.options.length ? "Other…" : "Your answer")}
          placeholderTextColor={colors.foregroundMuted}
          accessibilityLabel={`Other answer: ${question.header}`}
          multiline
          style={{ color: colors.foreground, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 10, fontSize: 13 }}
        />
      ) : null}
    </View>
  );
}

/** A request opened from its card. */
export interface OpenRequest {
  agent: AgentRef;
  pending: PendingPermission;
}

const questionsOf = (request: PermissionRequest) => (request.kind === "question" ? parseQuestions(request.input) : null);

/** Sends one answer at a time. Stays busy after a success, because the request is gone then. */
function useSend({ agent, pending }: OpenRequest, onDone?: () => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const send = async (response: Response) => {
    if (busy) return;
    setBusy(true);
    try {
      await answer(agent, pending.request.id, response);
      onDone?.();
      await refreshHosts([agent.hostId]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
      setBusy(false);
    }
  };
  return { busy, send };
}

/** A double click must not also answer the request that takes this one's place. */
const ARM_MS = 700;

/**
 * Buttons for a waiting card's first request: a tool approval or a choice question. Plans and mode
 * changes are answered in the session, since allowing them also changes how the agent runs.
 * Give it the request's ID as `key`, so nothing carries over to the next request.
 */
export function AnswerActions({ agent, pending, theme, inline, onReview }: OpenRequest & {
  theme: PluginTheme;
  /** The card shows the request, so a short command can be allowed without opening it. */
  inline: boolean;
  onReview: (request: OpenRequest) => void;
}) {
  const { colors } = theme;
  const { request } = pending;
  const { busy, send } = useSend({ agent, pending });
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), ARM_MS);
    return () => clearTimeout(timer);
  }, []);
  const question = request.kind === "question";
  if (question ? !questionsOf(request) : request.kind !== "tool") return null;

  if (!inline || !fitsCard(pending)) {
    return (
      <CardButton theme={theme} icon="MessageCircleReply" label={question ? "Answer" : "Review"} color={colors.statusWarning} disabled={false} onPress={() => onReview({ agent, pending })} />
    );
  }
  return toolChoices(request).map((choice) => (
    <CardButton
      key={choice.label}
      theme={theme}
      icon={choice.allow ? "Check" : "X"}
      label={choice.label}
      color={choice.allow ? colors.statusSuccess : colors.statusDanger}
      disabled={busy || !armed}
      onPress={() => void send(choice.response)}
    />
  ));
}

function CodeBlock({ theme, text }: { theme: PluginTheme; text: string }) {
  const { colors } = theme;
  return (
    <Text selectable style={{ color: colors.foreground, backgroundColor: colors.surface1, borderRadius: 8, padding: 10, fontSize: 12, lineHeight: 18, fontFamily: "monospace" }}>
      {text}
    </Text>
  );
}

/** The whole request and its answer. Lives outside the card list, so a draft survives reordering. */
export function AnswerDialog({ agent, pending, live, theme, onClose }: OpenRequest & {
  live: AgentLiveMap;
  theme: PluginTheme;
  onClose: () => void;
}) {
  const { colors } = theme;
  const { request } = pending;
  const { busy, send } = useSend({ agent, pending }, onClose);
  const questions = useMemo(() => questionsOf(request), [request]);
  const [answers, setAnswers] = useState<readonly Answer[]>(() => questions?.map(() => EMPTY_ANSWER) ?? []);
  // Unknown while the host cannot be read, so only a request that is known to be gone counts.
  const current = live.get(liveKey(agent.hostId, agent.id));
  const gone = !busy && current !== undefined && !current.pending.some((item) => item.id === request.id);
  const { command, rest } = requestParts(request);
  const muted = { color: colors.foregroundMuted, fontSize: 13, lineHeight: 19 };

  return (
    <Modal
      title={questions ? "Answer the question" : `Allow ${pending.name}?`}
      open
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <Modal.Content>
        {questions ? (
          questions.map((question, index) => (
            <QuestionField
              key={index}
              theme={theme}
              question={question}
              answer={answers[index] ?? EMPTY_ANSWER}
              onChange={(change) => setAnswers((all) => all.map((item, at) => (at === index ? change(item) : item)))}
            />
          ))
        ) : (
          <>
            {request.description ? <Text style={muted}>{request.description}</Text> : null}
            {command !== null ? <CodeBlock theme={theme} text={command} /> : null}
            {Object.keys(rest).length > 0 ? (
              <CodeBlock theme={theme} text={JSON.stringify(rest, null, 2)} />
            ) : command === null && !request.description ? (
              <Text style={muted}>The agent gave no details. Open the session to see what it is doing.</Text>
            ) : null}
          </>
        )}
        {gone ? <Text style={{ ...muted, color: colors.statusWarning }}>This request is no longer waiting. It was answered elsewhere or canceled.</Text> : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
          {questions ? (
            <ModalButton
              theme={theme}
              label={busy ? "Sending…" : "Send answer"}
              primary
              disabled={busy || gone || !questions.every((question, index) => isAnswered(question, answers[index] ?? EMPTY_ANSWER))}
              onPress={() => void send({ behavior: "allow", updatedInput: { ...request.input, answers: buildAnswers(questions, answers) } })}
            />
          ) : (
            toolChoices(request).map((choice) => (
              <ModalButton key={choice.label} theme={theme} label={choice.label} primary={choice.allow} disabled={busy || gone} onPress={() => void send(choice.response)} />
            ))
          )}
        </View>
      </Modal.Content>
    </Modal>
  );
}
