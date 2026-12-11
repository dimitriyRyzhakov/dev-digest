"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal, FormField, TextInput, SelectInput, Textarea } from "@devdigest/ui";
import type {
  Agent,
  AgentEvalCase,
  AgentEvalCaseDraft,
  EvalExpectation,
} from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useCreateEvalCase, useUpdateEvalCase } from "@/lib/hooks/evals";
import {
  buildInput,
  existingCaseId,
  formatExpectations,
  mapFieldErrors,
  parseExpectations,
  type FieldErrors,
} from "./helpers";
import { s } from "./styles";

export type EvalCaseEditorInitial = Partial<AgentEvalCaseDraft> &
  Partial<Pick<AgentEvalCase, "id" | "agent_id" | "source_link">>;

export interface EvalCaseEditorProps {
  mode: "draft" | "create" | "edit";
  initial?: EvalCaseEditorInitial;
  /** Fixed agent (agent Evals tab). When absent the user must pick one. */
  agentId?: string;
  agents: ReadonlyArray<Pick<Agent, "id" | "name">>;
  onClose: () => void;
  onSaved?: (saved: AgentEvalCase) => void;
  /** Where the "open existing case" link points (409 conflict). */
  existingCaseHref?: (caseId: string) => string;
}

const DEFAULT_HREF = (id: string) => `/eval/cases/${id}`;
const MODAL_WIDTH = 1040;

function FieldError({ messages }: { messages?: string[] }) {
  if (!messages?.length) return null;
  return (
    <div role="alert" style={s.error}>
      {messages.map((m) => (
        <div key={m}>{m}</div>
      ))}
    </div>
  );
}

/** Shared create / edit / draft modal for agent eval cases. All finding text is rendered as plain text. */
export function EvalCaseEditor({
  mode,
  initial,
  agentId,
  agents,
  onClose,
  onSaved,
  existingCaseHref = DEFAULT_HREF,
}: EvalCaseEditorProps) {
  const t = useTranslations("eval.caseEditor");
  const create = useCreateEvalCase();
  const update = useUpdateEvalCase();

  const fixedAgentId = agentId ?? initial?.agent_id ?? undefined;
  const [pickedAgent, setPickedAgent] = React.useState("");
  const [name, setName] = React.useState(initial?.name ?? "");
  const [diff, setDiff] = React.useState(initial?.input_diff ?? "");
  const [title, setTitle] = React.useState(initial?.input_meta?.title ?? "");
  const [body, setBody] = React.useState(initial?.input_meta?.body ?? "");
  const [notes, setNotes] = React.useState(initial?.notes ?? "");
  const [expText, setExpText] = React.useState(formatExpectations(initial?.expectations ?? []));
  const [tab, setTab] = React.useState<"diff" | "meta">("diff");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [generic, setGeneric] = React.useState<string[]>([]);
  const [conflictId, setConflictId] = React.useState<string | undefined>();

  const effectiveAgent = fixedAgentId ?? (pickedAgent || undefined);
  const sourceId = initial?.source_finding_id ?? null;
  const parsed = React.useMemo(() => parseExpectations(expText), [expText]);
  const kinds = parsed.ok ? new Set(parsed.value.map((e: EvalExpectation) => e.kind)) : new Set<string>();
  const pending = create.isPending || update.isPending;
  const canSave = !!effectiveAgent && parsed.ok && !pending;
  const agentName = agents.find((a) => a.id === effectiveAgent)?.name;

  const heading =
    mode === "edit" ? t("caseTitle", { name }) : mode === "draft" ? t("draftTitle") : t("newCase");

  const save = async () => {
    if (!effectiveAgent || !parsed.ok) return;
    setErrors({});
    setGeneric([]);
    setConflictId(undefined);
    const input = buildInput({
      name,
      diff,
      title,
      body,
      notes,
      expectations: parsed.value,
      sourceFindingId: sourceId,
    });
    try {
      const saved =
        mode === "edit" && initial?.id
          ? await update.mutateAsync({ id: initial.id, agentId: effectiveAgent, input })
          : await create.mutateAsync({ agentId: effectiveAgent, input });
      onSaved?.(saved);
      onClose();
    } catch (e) {
      if (!(e instanceof ApiError)) {
        setGeneric([t("fieldErrors.generic")]);
        return;
      }
      if (e.status === 409) {
        const id = existingCaseId(e.details);
        if (id) setConflictId(id);
        else setGeneric([e.message]);
      } else if (e.status === 422) {
        const { fields, unmapped } = mapFieldErrors(e.details);
        setErrors(fields);
        setGeneric(unmapped);
      } else {
        setGeneric([t("fieldErrors.generic")]);
      }
    }
  };

  const sourceLink = initial?.source_link;

  return (
    <Modal
      width={MODAL_WIDTH}
      title={
        <span>
          {heading}
          {mode === "draft" && (
            <span style={{ ...s.badge, marginLeft: 10 }}>{t("draftBadge")}</span>
          )}
        </span>
      }
      subtitle={agentName}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button kind="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button kind="primary" icon="Check" onClick={save} disabled={!canSave}>
            {pending ? t("saving") : t("save")}
          </Button>
        </div>
      }
    >
      <div style={s.grid}>
        <div style={s.left}>
          {!fixedAgentId && (
            <FormField label={t("agentLabel")} required>
              <SelectInput
                mono={false}
                value={pickedAgent}
                onChange={setPickedAgent}
                options={[
                  { value: "", label: t("chooseAgent") },
                  ...agents.map((a) => ({ value: a.id, label: a.name })),
                ]}
              />
              <FieldError messages={errors.agent} />
            </FormField>
          )}
          <FormField label={t("nameLabel")} required>
            <TextInput
              value={name}
              onChange={setName}
              placeholder={t("namePlaceholder")}
              mono
              aria-label={t("nameLabel")}
            />
            <FieldError messages={errors.name} />
          </FormField>

          {sourceId && (
            <div style={s.row}>
              <span style={s.hint}>{t("sourceFinding")}:</span>
              {sourceLink ? (
                <a href={`/repos/${sourceLink.repo_id}/pulls/${sourceLink.pr_number}`}>
                  {`#${sourceLink.pr_number}`}
                </a>
              ) : (
                <span style={s.hint}>{t("sourceUnavailable")}</span>
              )}
            </div>
          )}

          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>{t("inputLabel")}</div>
          <div role="tablist" style={s.tabs}>
            <button role="tab" aria-selected={tab === "diff"} style={s.tab(tab === "diff")} onClick={() => setTab("diff")}>
              {t("tabs.diff")}
            </button>
            <button role="tab" aria-selected={tab === "meta"} style={s.tab(tab === "meta")} onClick={() => setTab("meta")}>
              {t("tabs.prMeta")}
            </button>
          </div>
          {tab === "diff" ? (
            <div>
              {sourceId && <div style={s.hint}>{t("readOnlyInput")}</div>}
              <textarea
                className="mono"
                aria-label={t("tabs.diff")}
                style={s.area}
                rows={14}
                value={diff}
                readOnly={!!sourceId}
                placeholder={t("diffPlaceholder")}
                onChange={(e) => setDiff(e.target.value)}
              />
              <FieldError messages={errors.diff} />
            </div>
          ) : (
            <div>
              <FormField label={t("titleLabel")}>
                <TextInput
                  value={title}
                  onChange={setTitle}
                  placeholder={t("titlePlaceholder")}
                  aria-label={t("titleLabel")}
                />
                <FieldError messages={errors.title} />
              </FormField>
              <FormField label={t("bodyLabel")}>
                <Textarea value={body} onChange={setBody} placeholder={t("bodyPlaceholder")} rows={5} />
                <FieldError messages={errors.body} />
              </FormField>
            </div>
          )}
        </div>

        <div style={s.right}>
          <div style={s.row}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>{t("expectedOutput")}</span>
            <span style={parsed.ok ? s.valid : s.invalid} role="status">
              {parsed.ok ? t("validJson") : t("invalidJson")}
            </span>
            {kinds.has("must_find") && <span style={s.badge}>{t("mustFind")}</span>}
            {kinds.has("must_not_flag") && <span style={s.badge}>{t("mustNotFlag")}</span>}
          </div>
          <textarea
            className="mono"
            aria-label={t("expectationsJson")}
            style={s.area}
            rows={16}
            value={expText}
            onChange={(e) => setExpText(e.target.value)}
          />
          <FieldError messages={errors.expectations} />

          <div style={{ marginTop: 16 }}>
            <FormField label={t("notes")}>
              <Textarea value={notes} onChange={setNotes} placeholder={t("notesPlaceholder")} rows={3} />
              <FieldError messages={errors.notes} />
            </FormField>
          </div>

          {conflictId && (
            <div style={s.banner} role="alert">
              {t("existingCase")}{" "}
              <a href={existingCaseHref(conflictId)}>{t("openExisting")}</a>
            </div>
          )}
          {generic.length > 0 && (
            <div style={s.banner} role="alert">
              {generic.map((m) => (
                <div key={m}>{m}</div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
