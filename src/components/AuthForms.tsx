"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/app/login/actions";

type Action = (s: FormState, fd: FormData) => Promise<FormState>;

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn-primary" disabled={pending}>
      {pending ? "Un instant…" : `${label} →`}
    </button>
  );
}

function Message({ state }: { state: FormState }) {
  if (state.error) return <p className="msg msg-error" role="alert">{state.error}</p>;
  if (state.info) return <p className="msg msg-info" role="status">{state.info}</p>;
  return null;
}

export function EmailForm({ action }: { action: Action }) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className="form">
      <label htmlFor="email">Adresse email professionnelle</label>
      <input id="email" name="email" type="email" autoComplete="email" placeholder="prenom@demo.example" required autoFocus />
      <Message state={state} />
      <Submit label="Continuer" />
    </form>
  );
}

export function CodeForm({ action, label, submit }: { action: Action; label: string; submit: string }) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className="form">
      <label htmlFor="code">{label}</label>
      <input
        id="code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9 ]{6,7}"
        maxLength={7}
        placeholder="123456"
        className="code-input"
        required
        autoFocus
      />
      <Message state={state} />
      <Submit label={submit} />
    </form>
  );
}

/** Bouton secondaire branché sur une action sans champ (renvoi de code, récupération…). */
export function LinkAction({ action, label }: { action: () => Promise<FormState | void>; label: string }) {
  const [state, formAction] = useActionState(async () => (await action()) ?? {}, {} as FormState);
  return (
    <form action={formAction} className="link-form">
      <LinkSubmit label={label} />
      <Message state={state} />
    </form>
  );
}

function LinkSubmit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn-link" disabled={pending}>
      {label}
    </button>
  );
}
