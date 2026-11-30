import { PortalLogin } from "../PortalLogin";

export const metadata = { title: "Client login" };

export default async function ClientLoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const { next, reset } = await searchParams;
  return <PortalLogin portal="client" next={next} reset={reset} />;
}
