// «1 h 15 min»: el mismo formato para el tiempo dedicado y las estadísticas.
import { useTranslations } from "next-intl";
import { hoursAndMinutes } from "./clock";

export function useDuration(): (ms: number) => string {
  const t = useTranslations("focus.duration");
  return (ms) => {
    const { hours, minutes } = hoursAndMinutes(ms);
    if (hours === 0) return ms > 0 && minutes === 0 ? t("underMinute") : t("minutes", { minutes });
    return minutes === 0 ? t("wholeHours", { hours }) : t("hours", { hours, minutes });
  };
}
