// Keep frequent Bluetooth syncs from evicting the user's manual entries.
export function recentHistory(entries) {
  const rows = [...entries].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  let manual = 0;
  let sensor = 0;
  return rows.reverse().filter((entry) =>
    entry.source === "bluetooth" ? ++sensor <= 365 : ++manual <= 365
  ).reverse();
}
