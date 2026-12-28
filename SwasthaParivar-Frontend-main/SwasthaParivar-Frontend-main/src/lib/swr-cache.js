// Authenticated responses live only inside the current account's mounted SWR provider.
export const sessionCache = () => new Map();


export function clearSessionData() {
  for (const key of ["swastha-swr-cache", "swastha:last_thread_by_context",
    "swastha:last_thread_id", "swastha_reminder_draft", "sp_selected_member_id",
    "sp_active_view", "remedy_favs", "token", "user"]) {
    localStorage.removeItem(key);
  }
  for (const storage of [localStorage, sessionStorage]) {
    for (const key of Object.keys(storage)) {
      if (key.startsWith("swastha:ai_history:") || key === "remedies_red_flag_query") {
        storage.removeItem(key);
      }
    }
  }
}
