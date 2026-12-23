import type { PluginTheme } from "@getpaseo/plugin";
import { getPaseoClient, type AgentRef } from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { withAlpha } from "./palette";
import { buildAnswers, EMPTY_ANSWER, isAnswered, parseQuestions, type Answer, type Question } from "./question-form";
import { refreshHosts, type PendingPermission, type PermissionRequest } from "./use-host-agents";

type Response = Parameters<ReturnType<ReturnType<typeof getPaseoClient>["agents"]["ref"]>["respondToPermission"]>[0]["response"];
interface Choice {
  label: string;
  allow: boolean;
  response: Response;
}

const CONFIRM_MS = 15_000;
const CONFIRM_POLL_MS = 400;
/** A command this short is shown whole on the card, so it can be allowed there without opening it. */
const INLINE_COMMAND_CHARS = 90;

/** Sends an answer and waits until the request is gone: the daemon does not report a refused one. */
async function answer(agent: AgentRef, requestId: string, response: Response): Promise<void> {
  const ref = getPaseoClient(agent.hostId).agents.ref(agent.id);
  await ref.respondToPermission({ requestId, response });
  const deadline = Date.now() + CONFIRM_MS;
  while (Date.now() < deadline) {
    const current = await ref.refresh();
    if (!current?.agent.pendingPermissions.some((request) => request.id === requestId)) return;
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

const rawCommand = (request: PermissionRequest): string | null => {
  const command = (request.detail as { command?: unknown } | undefined)?.command ?? request.input?.command;
  return typeof command === "string" ? command : null;
};

/** Everything the tool was asked to do; nothing is shortened, because this is what gets allowed. */
const fullRequest = (request: PermissionRequest): string =>
  rawCommand(request) ?? JSON.stringify(request.input ?? request.detail ?? {}, null, 2);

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

/**
 * Answers a waiting card's first request: a tool approval or a choice question. Plans and mode
 * changes are answered in the session, since allowing them also changes how the agent runs.
 * Give it the request's ID as `key`, so answers never carry over to the next request.
 */
export function AnswerActions({ agent, pending, theme, inline }: {
  agent: AgentRef;
  pending: PendingPermission;
  theme: PluginTheme;
  /** The card shows the request, so a short command can be allowed without opening it. */
  inline: boolean;
}) {
  const { colors } = theme;
  const { request } = pending;
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const questions = useMemo(() => (request.kind === "question" ? parseQuestions(request.input) : null), [request.id]);
  const [answers, setAnswers] = useState<readonly Answer[]>(() => questions?.map(() => EMPTY_ANSWER) ?? []);
  if (request.kind !== "tool" && !questions) return null;

  const send = async (response: Response) => {
    if (busy) return;
    setBusy(true);
    try {
      await answer(agent, request.id, response);
      setOpen(false);
      // Stays busy: the card drops this request with the next read.
      await refreshHosts([agent.hostId]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
      setBusy(false);
    }
  };

  const choices = questions ? [] : toolChoices(request);
  const command = rawCommand(request);
  const short =
    inline && !questions && !request.actions?.length && !request.description && command !== null && !command.includes("\n") && command.length <= INLINE_COMMAND_CHARS;

  return (
    <>
      {short ? (
        choices.map((choice) => (
          <CardButton
            key={choice.label}
            theme={theme}
            icon={choice.allow ? "Check" : "X"}
            label={choice.label}
            color={choice.allow ? colors.statusSuccess : colors.statusDanger}
            disabled={busy}
            onPress={() => void send(choice.response)}
          />
        ))
      ) : (
        <CardButton theme={theme} icon="MessageCircleReply" label={questions ? "Answer" : "Review"} color={colors.statusWarning} disabled={busy} onPress={() => setOpen(true)} />
      )}
      <Modal
        title={questions ? "Answer the question" : `Allow ${pending.name}?`}
        open={open}
        onOpenChange={(next) => {
          if (!next && !busy) setOpen(false);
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
                onChange={(change) => setAnswers((current) => current.map((item, at) => (at === index ? change(item) : item)))}
              />
            ))
          ) : (
            <>
              {request.description ? <Text style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 19 }}>{request.description}</Text> : null}
              <Text selectable style={{ color: colors.foreground, backgroundColor: colors.surface1, borderRadius: 8, padding: 10, fontSize: 12, lineHeight: 18, fontFamily: "monospace" }}>
                {fullRequest(request)}
              </Text>
            </>
          )}
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
            {questions ? (
              <ModalButton
                theme={theme}
                label={busy ? "Sending…" : "Send answer"}
                primary
                disabled={busy || !questions.every((question, index) => isAnswered(question, answers[index] ?? EMPTY_ANSWER))}
                onPress={() => void send({ behavior: "allow", updatedInput: { ...request.input, answers: buildAnswers(questions, answers) } })}
              />
            ) : (
              choices.map((choice) => (
                <ModalButton key={choice.label} theme={theme} label={choice.label} primary={choice.allow} disabled={busy} onPress={() => void send(choice.response)} />
              ))
            )}
          </View>
        </Modal.Content>
      </Modal>
    </>
  );
}
