"use client";
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md py-20 text-center">
      <h1 className="font-display text-[20px] font-bold">Something went wrong</h1>
      <p className="mt-2 text-[13.5px] text-muted">{error.message?.length < 200 && !/sql|postgres|relation/i.test(error.message) ? error.message : "The action could not be completed. Nothing was changed."}</p>
      {error.digest && <p className="mt-1 text-[12px] text-faint">Ref: {error.digest}</p>}
      <button onClick={reset} className="mt-5 h-9 rounded-lg bg-ink px-4 text-[13px] font-medium text-surface">Try again</button>
    </div>
  );
}
