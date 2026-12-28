// Navigation questions should not initiate medical intake or modify a schedule.
export function appHelp(message) {
  const text = message.trim().toLowerCase();
  if (!/^(?:please |can you |how |where |help |show |open |create |set |add |edit |delete |remind me )/.test(text)) return null;
  if (/\b(?:reminders?|remind me|schedule a reminder)\b/.test(text)) {
    const reply = "Open Reminders and choose Create reminder. Pick the person, date, local time and recurrence, then save. Use List to edit or delete an existing schedule.";
    const draft = /^(?:please )?(?:remind me to |(?:create|set|add) (?:a )?reminder (?:for |to )?)(.+)/.exec(text);
    return { reply, suggestedReminder: draft ? { title: draft[1].slice(0, 120), type: "custom" } : null };
  }
  if (/\b(?:upload|open|download|find)\b.*\breports?\b/.test(text)) {
    return { reply: "Open Reports and choose Upload report. Select the family member, file and report type. After saving, choose Open file or Extract text on the report card." };
  }
  if (/\b(?:invite|join|add)\b.*\b(?:family|household|member)\b/.test(text)) {
    return { reply: "Use Family to add a managed profile. To connect another account, share an invitation from the household. The other person can enter the code in Settings under Join a family." };
  }
  if (/\b(?:add|save|track|record|log)\b.*\b(?:health|vitals?|blood pressure|heart rate|steps|weight)\b/.test(text)) {
    return { reply: "Open Health, select a profile, enter your readings and save the snapshot. The same page shows recent readings and the timeline." };
  }
  return null;
}
