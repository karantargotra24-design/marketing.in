import Link from "next/link";
export default function NotFound() {
  return (
    <main className="grid min-h-[60vh] place-items-center px-6 text-center">
      <div><p className="font-display text-[40px] font-bold text-accent">404</p><h1 className="mt-1 text-[16px] font-semibold">Not found, or you don&apos;t have access</h1>
        <Link href="/" className="mt-4 inline-block text-[13.5px] underline">Go to dashboard</Link></div>
    </main>
  );
}
