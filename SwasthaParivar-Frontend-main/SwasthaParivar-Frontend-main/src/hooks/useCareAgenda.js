import useSWR from "swr";
import api from "../lib/api";
import { apiRetryConfig } from "../lib/swr";

const fetchCareAgenda = ([, timeZone, memberId]) => api.get("/reminders/agenda", {
  params: { timeZone, ...(memberId ? { memberId } : {}) },
  suppressErrorToast: true,
});

export const careItemKey = (item) => `${item.reminderId}:${item.scheduledAt}`;

export function useCareAgenda(memberId, enabled = true) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const swr = useSWR(enabled ? ["care-agenda", timeZone, memberId ?? null] : null, fetchCareAgenda, {
    ...apiRetryConfig, revalidateOnFocus: true, refreshInterval: 60000,
  });

  async function setCompleted(item, completed, earlier) {
    const updated = await api.put(`/reminders/${item.reminderId}/occurrence`, {
      scheduledAt: item.scheduledAt, revision: item.revision, completed, timeZone,
    }, { suppressErrorToast: true });

    await swr.mutate((previous) => previous && ({
      today: previous.today.map(row => careItemKey(row) === careItemKey(updated) ? updated : row),
      earlier: earlier
        ? [
            ...previous.earlier.filter(row => careItemKey(row) !== careItemKey(updated)),
            ...(!completed ? [updated] : []),
          ]
        : previous.earlier,
    }), { revalidate: false });
    void swr.mutate();
    return updated;
  }

  return {
    today: swr.data?.today ?? [],
    earlier: swr.data?.earlier ?? [],
    loading: !enabled || swr.isLoading,
    error: swr.error,
    timeZone,
    refresh: swr.mutate,
    setCompleted,
  };
}
