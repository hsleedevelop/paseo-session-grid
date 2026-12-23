/** Parses and answers a provider's choice question the way Paseo's own question card does. */
export interface QuestionOption {
  label: string;
  description?: string;
  preview?: string;
}

export interface Question {
  question: string;
  header: string;
  options: QuestionOption[];
  multiSelect: boolean;
  /** The provider takes a typed answer besides, or instead of, the options. */
  allowText: boolean;
  allowEmpty: boolean;
  placeholder?: string;
}

export interface Answer {
  selected: readonly number[];
  text: string;
}

export const EMPTY_ANSWER: Answer = { selected: [], text: "" };

const text = (value: unknown) => (typeof value === "string" ? value : undefined);

/** Null when any part is not in the known shape; such a question is answered in its session. */
export function parseQuestions(input: Record<string, unknown> | undefined): Question[] | null {
  if (!Array.isArray(input?.questions) || input.questions.length === 0) return null;
  const questions: Question[] = [];
  for (const raw of input.questions as (Record<string, unknown> | null)[]) {
    const question = text(raw?.question);
    const header = text(raw?.header);
    if (!raw || question === undefined || header === undefined || !Array.isArray(raw.options)) return null;
    const options: QuestionOption[] = [];
    for (const option of raw.options as (Record<string, unknown> | null)[]) {
      const label = text(option?.label);
      if (label === undefined) return null;
      options.push({ label, description: text(option?.description), preview: text(option?.preview) });
    }
    questions.push({
      question,
      header,
      options,
      multiSelect: raw.multiSelect === true,
      allowText: options.length === 0 || raw.allowOther === true || raw.isOther === true,
      allowEmpty: raw.allowEmpty === true,
      placeholder: text(raw.placeholder),
    });
  }
  return questions;
}

export function isAnswered(question: Question, answer: Answer): boolean {
  return answer.selected.length > 0 || (question.allowText && (answer.text.trim() !== "" || question.allowEmpty));
}

/** Providers read answers by question text or by header, so each answer is sent under both. */
export function buildAnswers(questions: readonly Question[], answers: readonly Answer[]): Record<string, string> {
  const out: Record<string, string> = {};
  questions.forEach((question, index) => {
    const { selected, text: typed } = answers[index] ?? EMPTY_ANSWER;
    const labels = selected.map((option) => question.options[option]!.label);
    const other = question.allowText ? typed.trim() : "";
    // A typed answer joins the checked options, and replaces a single choice.
    const parts = other === "" ? labels : question.multiSelect ? [...labels, other] : [other];
    if (parts.length === 0 && !(question.allowEmpty && question.options.length === 0)) return;
    out[question.header] = parts.join(", ");
    out[question.question] = parts.join(", ");
  });
  return out;
}
