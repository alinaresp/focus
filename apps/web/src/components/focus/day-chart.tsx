"use client";

// Barras de tiempo de foco por día (TRD §4, chart.js). Una sola serie en teal: el naranja es solo de la
// sesión en curso (DESIGN-SYSTEM §1). Los colores salen de los tokens del tema; la tabla de al lado
// lleva los mismos datos para quien no ve el gráfico.
import {
  BarElement,
  CategoryScale,
  Chart as ChartJs,
  type ChartOptions,
  LinearScale,
  Tooltip,
} from "chart.js";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { Bar } from "react-chartjs-2";
import { formatDay } from "../board/format";
import { useDuration } from "./duration";

ChartJs.register(BarElement, CategoryScale, LinearScale, Tooltip);

const TOKENS = ["primary", "primary-hover", "muted-foreground", "border", "card", "foreground"];
type Colors = Record<string, string>;

function readColors(): Colors {
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(
    TOKENS.map((name) => [name, style.getPropertyValue(`--color-${name}`).trim()]),
  );
}

/** Marcas redondas del eje: de 15 en 15 minutos, por horas o de varias en varias. */
function stepFor(maxMinutes: number): number {
  return [5, 15, 30, 60, 120, 240].find((step) => maxMinutes / step <= 5) ?? 480;
}

export function DayChart({
  days,
  label,
}: {
  days: readonly { date: string; ms: number }[];
  label: string;
}) {
  const duration = useDuration();
  const { resolvedTheme } = useTheme();
  const [colors, setColors] = useState<Colors | null>(null);
  // Tras cambiar la clase del tema en <html>.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setColors(readColors()));
    return () => cancelAnimationFrame(frame);
  }, [resolvedTheme]);
  if (colors === null) return <div className="h-64" />;
  const minutes = days.map((day) => day.ms / 60_000);
  const font = { family: getComputedStyle(document.body).fontFamily };
  const text = { color: colors["muted-foreground"]!, font };
  const options: ChartOptions<"bar"> = {
    animation: false,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      tooltip: {
        displayColors: false,
        titleFont: font,
        bodyFont: font,
        backgroundColor: colors["card"]!,
        borderColor: colors["border"]!,
        borderWidth: 1,
        titleColor: colors["muted-foreground"]!,
        bodyColor: colors["foreground"]!,
        callbacks: { label: ({ dataIndex }) => duration(days[dataIndex]?.ms ?? 0) },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        border: { color: colors["border"]! },
        ticks: { ...text, maxRotation: 0, autoSkipPadding: 16 },
      },
      y: {
        beginAtZero: true,
        suggestedMax: 30,
        grid: { color: colors["border"]! },
        border: { display: false },
        ticks: {
          ...text,
          stepSize: stepFor(Math.max(30, ...minutes)),
          callback: (value) => duration(Number(value) * 60_000),
        },
      },
    },
  };
  return (
    <div className="relative h-64 w-full">
      <Bar
        aria-label={label}
        options={options}
        data={{
          labels: days.map((day) => formatDay(day.date, null)),
          datasets: [
            {
              data: minutes,
              backgroundColor: colors["primary"]!,
              hoverBackgroundColor: colors["primary-hover"]!,
              borderRadius: { topLeft: 4, topRight: 4 },
              borderSkipped: "bottom",
              maxBarThickness: 24,
              categoryPercentage: 0.9,
              barPercentage: 0.9,
            },
          ],
        }}
      />
    </div>
  );
}
