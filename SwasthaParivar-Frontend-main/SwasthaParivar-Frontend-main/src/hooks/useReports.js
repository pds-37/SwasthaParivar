import { useMemo } from "react";
import useSWR from "swr";

import api from "../lib/api";
import { apiRetryConfig } from "../lib/swr";

const fetchReports = () => api.all("/reports");

export const useReports = () => {
  const swr = useSWR("reports", fetchReports, { ...apiRetryConfig, refreshInterval: 600000 });

  const reports = useMemo(() => {
    if (Array.isArray(swr.data)) return swr.data;
    if (Array.isArray(swr.data?.reports)) return swr.data.reports;
    if (Array.isArray(swr.data?.data)) return swr.data.data;
    return [];
  }, [swr.data]);

  const uploadReport = async (formData, onProgress) => {
    const created = await api.post("/reports/upload", formData, {
      suppressErrorToast: true,
      onUploadProgress: onProgress,
      headers: {
        "Content-Type": "multipart/form-data",
      },
    });

    await swr.mutate((previous) => {
      const current = Array.isArray(previous) ? previous : previous?.reports || [];
      return [created, ...current];
    }, false);

    swr.mutate();
    return created;
  };

  const analyzeReport = async (reportId) => {
    const analyzed = await api.post(`/reports/${reportId}/analyse`, {}, { suppressErrorToast: true });
    await swr.mutate((previous) => {
      const current = Array.isArray(previous) ? previous : previous?.reports || [];
      return current.map((report) => (report.id === analyzed.id ? analyzed : report));
    }, false);
    swr.mutate();
    return analyzed;
  };

  return {
    reports,
    loading: swr.isLoading,
    error: swr.error,
    mutate: swr.mutate,
    uploadReport,
    analyzeReport,
    deleteReport: async (reportId) => {
      await api.delete(`/reports/${reportId}`);
      await swr.mutate((previous) => {
        const current = Array.isArray(previous) ? previous : previous?.reports || [];
        return current.filter((report) => report.id !== reportId);
      }, false);
      swr.mutate();
    },
  };
};

export default useReports;
