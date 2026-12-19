import { redirect } from "next/navigation";
import { getSessionUser, isStaff } from "@/services/auth";

export default async function Home() {
  const u = await getSessionUser();
  redirect(!u ? "/login" : isStaff(u) ? "/dashboard" : "/portal");
}
