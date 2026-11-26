"use client";

import { useState } from "react";

/** Consigne prête à coller dans Claude, avec un bouton de copie. */
export function CopyPrompt({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("Copiez la consigne :", text);
    }
  };
  return (
    <details className="acq-prompt">
      <summary>Voir la consigne à donner à Claude →</summary>
      <div className="acq-prompt-actions">
        <button type="button" className="btn-secondary btn-small" onClick={copy}>
          {copied ? "Copiée ✓" : "Copier la consigne"}
        </button>
      </div>
      <pre className="acq-prompt-text">{text}</pre>
    </details>
  );
}
