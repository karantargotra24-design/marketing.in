"use client";

import { createContext, useActionState, useContext, useEffect, useRef, useState, useTransition, type ReactNode, type RefObject } from "react";
import { useFormStatus } from "react-dom";
import { Loader2, X } from "lucide-react";
import type { ActionState } from "@/lib/actionState";
import { btn, cx } from "./kit";

const PendingCtx = createContext<boolean | null>(null);
/** True while the enclosing form's action runs (KeepForm context, else React's form status). */
export function useFormPending() {
  const ctx = useContext(PendingCtx);
  const { pending } = useFormStatus();
  return ctx ?? pending;
}

/**
 * A form that runs its action in a transition instead of React's built-in form action, so a rejected submission keeps what the
 * person typed (React 19 resets uncontrolled fields after every form action, which wiped inputs on validation errors).
 * Reset on success is opt-in (ActionForm resetOnSuccess).
 */
export function KeepForm({ action, children, className, formRef }: { action: (fd: FormData) => void; children: ReactNode; className?: string; formRef?: RefObject<HTMLFormElement | null> }) {
  const [pending, startTransition] = useTransition();
  return (
    <PendingCtx.Provider value={pending}>
      <form ref={formRef} className={className} onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter ?? undefined);
        startTransition(() => action(fd));
      }}>{children}</form>
    </PendingCtx.Provider>
  );
}

export function SubmitButton({ children, variant = "primary", size = "md", pendingText, className, disabled }: {
  children: ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md"; pendingText?: string; className?: string; disabled?: boolean;
}) {
  const pending = useFormPending();
  return (
    <button type="submit" disabled={pending || disabled} className={cx(btn(variant, size), className)}>
      {pending && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
      {pending && pendingText ? pendingText : children}
    </button>
  );
}

/** Form bound to a server action returning ActionState; shows the result inline and can reset/close on success. */
export function ActionForm({ action, children, className, resetOnSuccess = false, onSuccess }: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>; children: ReactNode; className?: string;
  resetOnSuccess?: boolean; onSuccess?: () => void;
}) {
  const [state, run] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) { if (resetOnSuccess) ref.current?.reset(); onSuccess?.(); }
  }, [state, resetOnSuccess, onSuccess]);
  return (
    <KeepForm formRef={ref} action={run} className={className}>
      {children}
      {state?.error && <p role="alert" className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">{state.error}</p>}
      {state?.ok && state.message && <p role="status" className="mt-3 rounded-lg bg-good-soft px-3 py-2 text-[13px] text-good">{state.message}</p>}
    </KeepForm>
  );
}

/** Native <dialog> modal with its own trigger button. Closes after a successful ActionForm inside it. */
export function Modal({ trigger, title, description, children, triggerVariant = "primary", triggerSize = "md", wide, defaultOpen }: {
  trigger: ReactNode; title: string; description?: string; children: (close: () => void) => ReactNode;
  triggerVariant?: "primary" | "secondary" | "ghost" | "danger"; triggerSize?: "sm" | "md"; wide?: boolean; defaultOpen?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(Boolean(defaultOpen));
  const [key, setKey] = useState(0);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  const close = () => setOpen(false);
  return (
    <>
      <button type="button" className={btn(triggerVariant, triggerSize)} onClick={() => { setKey((k) => k + 1); setOpen(true); }}>{trigger}</button>
      <dialog ref={ref} onClose={close} className={cx("m-auto w-[calc(100%-2rem)] rounded-2xl border border-line bg-surface p-0 text-ink shadow-2xl", wide ? "max-w-2xl" : "max-w-lg")}
        onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 className="font-display text-[16px] font-bold">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
          <button type="button" onClick={close} aria-label="Close" className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-ink"><X className="size-4" /></button>
        </div>
        <div key={key} className="max-h-[75vh] overflow-y-auto px-5 py-4">{open && children(close)}</div>
      </dialog>
    </>
  );
}

/** A submit button that asks for confirmation first. */
export function ConfirmSubmit({ children, message, variant = "danger", size = "sm" }: { children: ReactNode; message: string; variant?: "danger" | "secondary" | "ghost"; size?: "sm" | "md" }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={btn(variant, size)} onClick={(e) => { if (!confirm(message)) e.preventDefault(); }}>
      {pending && <Loader2 className="size-3.5 animate-spin" aria-hidden />}{children}
    </button>
  );
}

/** Auto-submits a GET filter form when a select changes. */
export function AutoSubmitSelect(props: React.ComponentProps<"select">) {
  return <select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={btn("secondary", "sm")} onClick={async () => { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      {done ? "Copied" : label}
    </button>
  );
}
