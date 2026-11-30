import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { accesosSections, configuracionSections, firstSectionHref } from "../nav-sections";

export default async function AdminIndexPage() {
  const session = await requireSession();
  redirect(firstSectionHref(accesosSections(session)) ?? firstSectionHref(configuracionSections(session)) ?? "/");
}
