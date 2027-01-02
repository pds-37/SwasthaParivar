// Linked adults control their own profile. A dependent's designated manager
// can use it, and legacy dependents fall back to their recorded owner.
export function canAnalyzeMember(userId, member) {
  const sameUser = (id) => id != null && String(id) === String(userId);
  if (!userId || !member) return false;
  if (member.linkedUserId) return sameUser(member.linkedUserId);
  if (member.profileType === "self") return sameUser(member.user);
  return member.profileType === "dependent" && sameUser(member.managedByUserId || member.user);
}

const recordRequest = /\b(?:my|our|saved|recorded|previous|latest|recent)\b.*\b(?:history|records?|profile|readings?|medicines?|medications?|allergies|conditions?|vitals?|blood pressure|blood sugar|glucose|heart rate|sleep|weight|steps|spo2)\b/i;
const personalConcern = /\b(?:i|we|he|she|they|my)\b.*\b(?:have|has|feel|feels|am|is experiencing|took|take|taking)\b/i;

const healthConcern = /\b(?:pain|ache|fever|cough|headache|rash|vomit\w*|diarrhea|dizz\w*|breath\w*|fatigue|nausea|symptoms?|medicine|medications?|tablets?|allerg(?:y|ies)|blood pressure|blood sugar|glucose|pulse|heart rate|sleep|weight|spo2|pregnan\w*|diabet\w*|asthma|diagnos\w*)\b/i;

export function shouldUseChatProfile({ message, profileContext, memberId, disabledProfiles = [] }) {
  if (!memberId || profileContext === "off" || disabledProfiles.some((id) => String(id) === String(memberId))) {
    return false;
  }
  return profileContext === "requested" || recordRequest.test(message) ||
    (personalConcern.test(message) && healthConcern.test(message));
}
