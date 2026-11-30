import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { accesosSections, firstSectionHref } from "../../nav-sections";

export default async function AccesosIndexPage() {
  const session = await requireSession();
  redirect(firstSectionHref(accesosSections(session)) ?? "/");
}
