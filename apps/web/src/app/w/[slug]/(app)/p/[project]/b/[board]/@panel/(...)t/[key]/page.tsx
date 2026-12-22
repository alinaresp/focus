// `/t/<clave>` abierta desde el tablero: la URL cambia y la tarea sale como panel, con el tablero
// detrás (FLUJO §9). Al recargar o entrar por el enlace, es la página completa (app/t/[key]).
import { boardPath } from "../../../../../../../../../../../components/shell/paths";
import { TaskPanel } from "../../../../../../../../../../../components/task/task-panel";
import { loadTask } from "../../../../../../../../../../../server/task";

export default async function TaskPanelPage({
  params,
}: {
  params: Promise<{ slug: string; project: string; board: string; key: string }>;
}) {
  const { slug, project, board, key } = await params;
  const task = await loadTask(key);
  return <TaskPanel key={task.taskId} task={task} boardHref={boardPath(slug, project, board)} />;
}
