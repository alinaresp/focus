// Lo carga Next en el navegador antes que la página.
import { announceNavigation } from "./components/shell/navigation";

export function onRouterTransitionStart(url: string): void {
  announceNavigation(url);
}
