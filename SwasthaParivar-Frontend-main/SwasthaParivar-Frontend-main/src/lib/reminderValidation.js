export const validateReminderForm = ({ title, nextRunAt, selectedMembers }, now = Date.now()) => {
  const errors = {};

  if (!title.trim()) errors.title = "Reminder title is required.";
  if (!selectedMembers.length) errors.selectedMembers = "Select at least one family member.";

  if (!nextRunAt) {
    errors.nextRunAt = "Choose the reminder date and time.";
  } else {
    const timestamp = new Date(nextRunAt).getTime();
    if (!Number.isFinite(timestamp)) {
      errors.nextRunAt = "Choose a valid date and time.";
    } else if (timestamp <= now) {
      errors.nextRunAt = "Choose a future date and time.";
    }
  }

  return errors;
};
