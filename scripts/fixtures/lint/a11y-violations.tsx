// Debe fallar: onClick en un div, imagen sin alt y hook condicional (lint.a11y-violations-fail).
import { useState } from "react";

export function A11yViolations({ show }: { show: boolean }) {
  if (show) {
    useState(0);
  }
  return (
    <div onClick={() => undefined}>
      <img src="/logo.png" />
    </div>
  );
}
