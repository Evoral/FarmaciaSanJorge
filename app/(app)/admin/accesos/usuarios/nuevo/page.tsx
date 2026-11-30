import { listRolesAsignables } from "@/modules/usuarios/application/list-roles-asignables";
import { NuevoUsuarioForm } from "./nuevo-usuario-form";

export default async function NuevoUsuarioPage() {
  const roles = await listRolesAsignables();
  return <NuevoUsuarioForm roles={roles} />;
}
