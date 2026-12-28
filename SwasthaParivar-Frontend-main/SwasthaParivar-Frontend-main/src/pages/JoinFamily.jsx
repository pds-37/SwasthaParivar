import { useState } from "react";
import { CheckCircle2, Link2, LoaderCircle, TriangleAlert } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";

import { useAuth } from "../components/auth-context";
import { Button } from "../components/ui";
import api from "../lib/api";
import { trackEvent } from "../utils/analytics";
import "./JoinFamily.css";

const JoinFamily = () => {
  const { code } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading, updateUser } = useAuth();
  const [status, setStatus] = useState("idle");
  const [message, setMessage] = useState("");
  const [isAlreadyMember, setIsAlreadyMember] = useState(false);
  const shouldSignIn = !loading && !user;
  const hasInvalidCode = !code;

  const acceptInvite = async () => {
    setStatus("loading");
    try {
      const result = await api.post("/households/invitations/accept", { code });
      setIsAlreadyMember(Boolean(result.alreadyMember));
      setMessage(result.household?.name || "Your family workspace is ready.");
      setStatus("success");
      trackEvent(result.alreadyMember ? "household_join_already_member" : "household_join_completed");
      localStorage.removeItem("sp_selected_member_id");
      localStorage.setItem("sp_active_view", "family");
      const session = await api.get("/auth/session");
      updateUser(session.user);
    } catch (error) {
      setStatus("error");
      setMessage(error.message || "This invite could not be accepted.");
      trackEvent("household_join_failed");
    }
  };

  const authRedirect = `/auth?mode=signin&from=${encodeURIComponent(
    `${location.pathname}${location.search}${location.hash}`
  )}`;

  return (
    <div className="join-family-page">
      <Helmet>
        <title>Join Household | SwasthaParivar</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="app-shell join-family-shell">
        <article className="join-family-card card">
          {status === "loading" || loading ? (
            <>
              <div className="join-family-card__icon">
                <LoaderCircle size={22} className="spin" />
              </div>
              <h1 className="text-h3">Joining household</h1>
              <p>We&apos;re validating the invite and connecting your account.</p>
            </>
          ) : null}

          {status === "idle" && user && !loading && !hasInvalidCode && (
            <>
              <h1 className="text-h3">Join this household?</h1>
              <p>Joining with {user.email} connects your profile to this family. Household members can see shared health records, reminders and reports.</p>
              <div className="join-family-card__actions">
                <Button onClick={acceptInvite}>Join household</Button>
                <Button variant="secondary" onClick={() => navigate("/dashboard")}>Cancel</Button>
              </div>
            </>
          )}
          {shouldSignIn ? (
            <>
              <div className="join-family-card__icon">
                <Link2 size={22} />
              </div>
              <h1 className="text-h3">Sign in to join this household</h1>
              <p>
                Sign in to review the invitation before joining.
              </p>
              <div className="join-family-card__actions">
                <Button
                  onClick={() => {
                    trackEvent("household_join_requires_auth");
                    navigate(authRedirect);
                  }}
                >
                  Sign in or create account
                </Button>
                <Button variant="secondary" onClick={() => navigate("/")}>
                  Go home
                </Button>
              </div>
            </>
          ) : null}

          {status === "success" ? (
            <>
              <div className="join-family-card__icon">
                <CheckCircle2 size={22} />
              </div>
              <h1 className="text-h3">{isAlreadyMember ? "Already a member" : "Household joined"}</h1>
              <p>{message}</p>
              <div className="join-family-card__actions">
                <Button onClick={() => window.location.assign("/dashboard")}>Go to dashboard</Button>
                <Button variant="secondary" onClick={() => window.location.assign("/family")}>
                  Open family
                </Button>
              </div>
            </>
          ) : null}

          {hasInvalidCode || status === "error" ? (
            <>
              <div className="join-family-card__icon">
                <TriangleAlert size={22} />
              </div>
              <h1 className="text-h3">Invite unavailable</h1>
              <p>{hasInvalidCode ? "This invite link is incomplete." : message}</p>
              <div className="join-family-card__actions">
                <Button variant="secondary" onClick={() => navigate("/")}>
                  Go home
                </Button>
              </div>
            </>
          ) : null}
        </article>
      </div>
    </div>
  );
};

export default JoinFamily;
