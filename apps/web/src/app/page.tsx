import { redirect } from "next/navigation";

// Inicio tras entrar: Mis tareas del workspace activo (FLUJO, mapa de rutas).
export default function Home() {
  redirect("/me");
}
