import Report from "../models/reportmodel.js";
import HealthTimelineEvent from "../models/healthtimelineevent.js";
import { getIntelligenceMember } from "./ai/intelligenceService.js";
import { labResultsSchema } from "./ai/labExtractionService.js";

const metrics = {
  bloodPressure: "Blood pressure", heartRate: "Heart rate", bloodSugar: "Blood glucose",
  spO2: "Oxygen saturation", weight: "Weight", sleep: "Sleep", steps: "Steps",
};

export function mergeTimeline(member, reports, events) {
  const items = [];
  for (const [key, title] of Object.entries(metrics)) {
    for (const [i, entry] of (member.health?.[key] || []).slice(-365).entries()) {
      if (!Number.isFinite(new Date(entry.date).getTime()) || entry.value == null) continue;
      items.push({ id: key + "-" + i, type: "vital", title, date: entry.date,
        details: String(entry.value), source: entry.source || "manual" });
    }
  }
  for (const report of reports) {
    const id = String(report._id);
    items.push({ id: "report-" + id, type: "report", title: report.reportType,
      date: report.createdAt, details: report.originalName, reportId: id });
    let results = [];
    try { results = labResultsSchema.parse(JSON.parse(report.labResultsJson || "[]")); } catch {}
    results.forEach((lab, i) => items.push({
      id: "lab-" + id + "-" + i, type: "lab", title: lab.name,
      date: lab.date || report.createdAt, dateBasis: lab.date ? "reported" : "uploaded",
      details: [lab.value, lab.unit, lab.referenceRange && "Reference " + lab.referenceRange].filter(Boolean).join(" · "),
      reportId: id,
    }));
  }
  for (const event of events) {
    items.push({ id: String(event._id), type: event.type, title: event.title,
      date: event.date, details: event.details || "", editable: true });
  }
  return items.filter(item => Number.isFinite(new Date(item.date).getTime()))
    .sort((a, b) => new Date(b.date) - new Date(a.date) || a.id.localeCompare(b.id));
}

export async function getTimeline(userId, memberId, page, limit) {
  const member = await getIntelligenceMember(userId, memberId);
  const [reports, events] = await Promise.all([
    Report.find({ ownerId: userId, memberId }).select("-fileBuffer").sort({ createdAt: -1 }).limit(100),
    HealthTimelineEvent.find({ ownerId: userId, memberId }).sort({ date: -1 }).limit(200),
  ]);
  const items = mergeTimeline(member, reports, events);
  return { items: items.slice((page - 1) * limit, page * limit), total: items.length, page,
    pages: Math.ceil(items.length / limit), bounded: true };
}
