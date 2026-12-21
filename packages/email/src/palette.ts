// Los clientes de correo no leen las variables CSS de la web: los emails llevan los valores del
// tema claro de DESIGN-SYSTEM §2 en línea. `palette.test.ts` comprueba que coinciden con esa tabla.

export const palette = {
  "--color-background": "#F0FDFA",
  "--color-foreground": "#134E4A",
  "--color-card": "#FFFFFF",
  "--color-muted-foreground": "#475569",
  "--color-border": "#D5EEEA",
  "--color-primary": "#0F766E",
  "--color-on-primary": "#FFFFFF",
  "--color-link": "#0F766E",
} as const;

/** DESIGN-SYSTEM §3 y §4. */
export const typography = {
  family: "'Plus Jakarta Sans', Arial, Helvetica, sans-serif",
  body: "16px",
  small: "14px",
  title: "22px",
  lineHeight: "1.5",
} as const;

export const spacing = { 2: "8px", 4: "16px", 6: "24px", 8: "32px" } as const;
export const radius = { control: "6px", surface: "8px" } as const;
