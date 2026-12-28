import useSWR from "swr";
import api from "../lib/api";

export function useProviders() {
  return useSWR("/auth/providers", path => api.get(path, { suppressErrorToast: true }), {
    revalidateOnFocus: false,
  }).data || {};
}
