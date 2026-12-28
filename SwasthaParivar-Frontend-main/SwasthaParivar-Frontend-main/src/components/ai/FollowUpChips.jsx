import { AlarmPlus, Hospital, Target } from "lucide-react";

const FollowUpButton = ({ icon, label, onClick }) => (
  <button type="button" className="ai-followup-chip" onClick={onClick}>
    {icon}
    <span>{label}</span>
  </button>
);

export default function FollowUpChips({
  followUpPrompt,
  suggestedReminder,
  onCreateReminder,
  onAskFollowUp,
  onFindDoctor,
}) {
  return (
    <div className="ai-followup-chips">
      {suggestedReminder ? (
        <FollowUpButton
          icon={<AlarmPlus size={15} aria-hidden="true" />}
          label={`Set reminder: ${suggestedReminder.title}`}
          onClick={() => onCreateReminder?.(suggestedReminder)}
        />
      ) : null}

      {followUpPrompt ? (
        <FollowUpButton
          icon={<Target size={15} aria-hidden="true" />}
          label="Track these symptoms"
          onClick={() => onAskFollowUp?.(followUpPrompt)}
        />
      ) : null}

      {onFindDoctor ? (
        <FollowUpButton
          icon={<Hospital size={15} aria-hidden="true" />}
          label="Find a doctor"
          onClick={() => onFindDoctor()}
        />
      ) : null}
    </div>
  );
}
