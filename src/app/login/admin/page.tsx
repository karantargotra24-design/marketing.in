import { PortalLogin } from "../PortalLogin";

export const metadata = { title: "Admin login" };

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const { next, reset } = await searchParams;
  return <PortalLogin portal="admin" next={next} reset={reset} />;
}
