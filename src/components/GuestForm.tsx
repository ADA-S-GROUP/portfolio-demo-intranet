"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import type { GuestFormState } from "@/app/(app)/admin/invites/actions";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn-primary btn-small" disabled={pending}>
      {pending ? "Un instant…" : "Autoriser →"}
    </button>
  );
}

export function GuestForm({ action }: { action: (s: GuestFormState, fd: FormData) => Promise<GuestFormState> }) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className="guest-form">
      <label className="filter">
        <span>Email</span>
        <input name="email" type="email" required placeholder="prenom@cabinet.fr" />
      </label>
      <label className="filter">
        <span>Note (facultatif)</span>
        <input name="note" type="text" maxLength={200} placeholder="Cabinet, rôle…" />
      </label>
      <label className="filter">
        <span>Expire le (facultatif)</span>
        <input name="expires" type="date" />
      </label>
      <div className="filter-actions"><Submit /></div>
      {state.error && <p className="msg msg-error" role="alert">{state.error}</p>}
      {state.info && <p className="msg msg-info" role="status">{state.info}</p>}
    </form>
  );
}
