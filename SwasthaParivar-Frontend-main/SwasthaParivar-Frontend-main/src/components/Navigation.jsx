import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Bell,
  BellRing,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  FileText,
  HeartPulse,
  Home,
  Leaf,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  Settings,
  ShieldCheck,
  Sparkles,
  SunMedium,
  Users,
  X,
} from "lucide-react";

import ProfileAvatar from "./common/ProfileAvatar";
import { getSubscriptionStatus, subscribePush } from "../hooks/usePush";
import { howToUseNote, howToUseSteps } from "../lib/howToUse";
import { PERMISSIONS, filterAuthorizedLinks } from "../lib/permissions";
import { useFamilyStore } from "../store/family-store";
import { useUIStore } from "../store/ui-store";
import { useThemeMode } from "../theme/theme-context";
import { useAuth } from "./auth-context";
import { Button, Modal } from "./ui";
import "./Navigation.css";

const publicLinks = [
  { path: "/#features", label: "Features" },
  { path: "/#how-to-use", label: "How it works" },
  { path: "/family-health-records", label: "Guides" },
  { path: "/remedy-library", label: "Remedies" },
  { path: "/pricing", label: "Pricing" },
];

const primaryLinks = [
  { path: "/dashboard", label: "Home", icon: Home },
  { path: "/family", label: "Family", icon: Users },
  { path: "/reminders", label: "Reminders", icon: Bell },
  { path: "/reports", label: "Reports", icon: FileText },
  { path: "/ai-chat", label: "Family AI", icon: MessageSquareText },
];

const secondaryLinks = [
  { path: "/health", label: "Health", icon: HeartPulse },
  { path: "/remedies", label: "Remedies", icon: Leaf },
  { path: "/command-center", label: "Command Center", icon: ShieldCheck, requiredPermission: PERMISSIONS.DISTRICT_OVERVIEW },
  { path: "/asha-portal", label: "ASHA Field", icon: ClipboardList, requiredPermission: PERMISSIONS.SURVEY_SUBMIT },
  { path: "/settings", label: "Settings", icon: Settings },
];

const guideStepIcons = [Users, ClipboardList, Sparkles];

const Navigation = ({ variant = "app" }) => {
  const { user, logout } = useAuth();
  const { mode, toggleTheme } = useThemeMode();
  const {
    members,
    household,
    selfMember,
    activeView,
    selectedMember,
    setSelectedMember,
    setActiveView,
  } = useFamilyStore();
  const { sidebarCollapsed, setSidebarCollapsed } = useUIStore();
  const location = useLocation();
  const navigate = useNavigate();
  const isPublic = variant === "public";
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [publicMenuOpen, setPublicMenuOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [pushStatus, setPushStatus] = useState("loading");

  useEffect(() => {
    if (user) getSubscriptionStatus().then(setPushStatus);
  }, [user, location.pathname]);

  useEffect(() => {
    if (!publicMenuOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setPublicMenuOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [publicMenuOpen]);

  const handleSubscribePush = async () => {
    const result = await subscribePush();
    if (result === "subscribed") {
      setPushStatus("subscribed");
    } else {
      setPushStatus(await getSubscriptionStatus());
    }
  };

  useEffect(() => {
    if (isPublic) return undefined;

    document.documentElement.classList.toggle("sidebar-collapsed", sidebarCollapsed);
    return () => {
      document.documentElement.classList.remove("sidebar-collapsed");
    };
  }, [isPublic, sidebarCollapsed]);

  const currentPrimary = useMemo(
    () =>
      primaryLinks.find(
        (item) =>
          location.pathname === item.path ||
          (item.path !== "/dashboard" && location.pathname.startsWith(`${item.path}/`))
      )?.path || "/dashboard",
    [location.pathname]
  );

  const visibleSecondaryLinks = useMemo(
    () => filterAuthorizedLinks(secondaryLinks, user),
    [user]
  );

  const allAppLinks = [...primaryLinks, ...visibleSecondaryLinks];
  const memberScope = activeView === "self" ? "self" : selectedMember?._id || "family";
  const selectedScopeName =
    activeView === "self"
      ? selfMember?.name || "My profile"
      : selectedMember?.name || household?.name || "All family";

  const handleScopeChange = (value) => {
    if (location.pathname.startsWith("/health")) {
      const id = value === "self" ? selfMember?._id : value;
      navigate(id && id !== "family" ? `/health/${id}` : "/health", { replace: true });
    }
    if (value === "self") {
      setSelectedMember(selfMember || null);
      setActiveView("self", { selfMember });
      return;
    }

    const nextSelectedMember =
      value === "family"
        ? null
        : members.find((member) => member._id === value) || null;

    setSelectedMember(nextSelectedMember);
    setActiveView("family", { selectedMember: nextSelectedMember });
  };

  if (isPublic) {
    return (
      <header className="public-nav">
        <div className="public-nav__inner">
          <Link className="public-nav__brand" to="/">
            <span className="public-nav__mark" style={{ background: "transparent", boxShadow: "none" }}>
              <img src="/swastha_parivar_fast.svg" alt="SwasthaParivar Logo" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
            </span>
            <span>
              <strong>SwasthaParivar</strong>
              <small>Family Health OS</small>
            </span>
          </Link>

          <nav className="public-nav__links" aria-label="Public navigation">
            {publicLinks.map((link) => (
              <Link key={link.label} to={link.path}>
                {link.label}
              </Link>
            ))}
          </nav>

          <div className="public-nav__actions">
            <button type="button" className="icon-btn public-nav__theme-button" onClick={toggleTheme} aria-label="Toggle theme">
              {mode === "dark" ? <SunMedium size={18} /> : <Moon size={18} />}
            </button>
            <Button as={Link} to="/auth?mode=signin" size="sm" className="public-nav__signin">
              Sign in
            </Button>
            <button
              type="button"
              className="icon-btn public-nav__menu-button"
              onClick={() => setPublicMenuOpen((open) => !open)}
              aria-label={publicMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={publicMenuOpen}
              aria-controls="public-mobile-nav"
            >
              {publicMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>
        <nav id="public-mobile-nav" className="public-nav__mobile-links" aria-label="Mobile public navigation" hidden={!publicMenuOpen}>
          {publicLinks.map((link) => (
            <Link key={link.label} to={link.path} onClick={() => setPublicMenuOpen(false)}>
              {link.label}<ArrowRight size={16} aria-hidden="true" />
            </Link>
          ))}
          <Link to="/auth?mode=signup" onClick={() => setPublicMenuOpen(false)}>
            Get started<ArrowRight size={16} aria-hidden="true" />
          </Link>
          <Link to="/auth?mode=signin" onClick={() => setPublicMenuOpen(false)}>
            Sign in<ArrowRight size={16} aria-hidden="true" />
          </Link>
          <button type="button" onClick={toggleTheme}>
            Switch to {mode === "dark" ? "light" : "dark"} mode
          </button>
        </nav>
      </header>
    );
  }

  return (
    <>
      <header className="mobile-app-header">
        <button
          type="button"
          className="icon-btn"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open navigation"
        >
          <Menu size={18} />
        </button>

        <Link className="mobile-app-header__brand" to="/dashboard">
          <span className="mobile-app-header__mark" style={{ background: "transparent", boxShadow: "none" }}>
            <img src="/swastha_parivar_fast.svg" alt="SwasthaParivar Logo" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
          </span>
          <span>
            <strong>SwasthaParivar</strong>
            <small>{selectedScopeName}</small>
          </span>
        </Link>

        <button type="button" className="icon-btn" onClick={toggleTheme} aria-label="Toggle theme">
          {mode === "dark" ? <SunMedium size={18} /> : <Moon size={18} />}
        </button>
      </header>

      <aside className={`app-sidebar ${sidebarCollapsed ? "is-collapsed" : ""}`}>
        <div className="app-sidebar__header">
          <Link className="app-sidebar__brand" to="/dashboard">
            <span className="app-sidebar__mark" style={{ background: "transparent", boxShadow: "none" }}>
              <img src="/swastha_parivar_fast.svg" alt="SwasthaParivar Logo" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
            </span>
            <span className="app-sidebar__brand-copy">
              <strong>SwasthaParivar</strong>
              <small>AI household care</small>
            </span>
          </Link>

          <button
            type="button"
            className="icon-btn app-sidebar__collapse"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {sidebarCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </button>
        </div>

        <div className="app-sidebar__scope card">
          <span className="app-sidebar__scope-label">Care scope</span>
          <select
            value={memberScope}
            onChange={(event) => handleScopeChange(event.target.value)}
          >
            <option value="family">All family</option>
            {selfMember ? <option value="self">My profile</option> : null}
            {members.filter(member => member._id !== selfMember?._id || selectedMember?._id === member._id && activeView !== "self").map((member) => (
              <option key={member._id} value={member._id}>
                {member.name}
              </option>
            ))}
          </select>
          <small>{activeView === "self" ? "Self view is active." : "Household mode is active."}</small>
        </div>

        <nav className="app-sidebar__nav" aria-label="Primary application navigation">
          <div className="app-sidebar__group">
            <span className="app-sidebar__group-label">Core</span>
            {primaryLinks.map((item) => {
              const active =
                location.pathname === item.path ||
                (item.path !== "/dashboard" && location.pathname.startsWith(`${item.path}/`));
              const Icon = item.icon;

              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`app-sidebar__link ${active ? "is-active" : ""}`}
                  aria-current={active ? "page" : undefined}
                  title={sidebarCollapsed ? item.label : undefined}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>

          <div className="app-sidebar__group">
            <span className="app-sidebar__group-label">More</span>
            {visibleSecondaryLinks.map((item) => {
              const active =
                location.pathname === item.path ||
                location.pathname.startsWith(`${item.path}/`);
              const Icon = item.icon;

              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`app-sidebar__link ${active ? "is-active" : ""}`}
                  aria-current={active ? "page" : undefined}
                  title={sidebarCollapsed ? item.label : undefined}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>

        <div className="app-sidebar__footer">
          <Button
            variant="ghost"
            size="sm"
            fullWidth={!sidebarCollapsed}
            leftIcon={<CircleHelp size={16} />}
            onClick={() => setGuideOpen(true)}
            className="app-sidebar__help-btn"
            aria-label="How to use"
            title="How to use"
          >
            {sidebarCollapsed ? null : "How to use"}
          </Button>

          {pushStatus !== "subscribed" && (
            <Button
              variant={pushStatus === "denied" ? "ghost" : "secondary"}
              size="sm"
              fullWidth={!sidebarCollapsed}
              leftIcon={<BellRing size={16} />}
              onClick={handleSubscribePush}
              className="app-sidebar__notify-btn"
              aria-label={pushStatus === "denied" ? "Notifications blocked" : "Enable reminders"}
              title={pushStatus === "denied" ? "Notifications blocked" : "Enable reminders"}
              disabled={pushStatus === "denied"}
            >
              {sidebarCollapsed ? null : pushStatus === "denied" ? "Blocked" : "Enable reminders"}
            </Button>
          )}

          <div className="app-sidebar__profile card">
            <ProfileAvatar name={user?.fullName} src={user?.avatarUrl} size="md" />
            <div className="app-sidebar__profile-copy">
              <strong>{user?.fullName || "Family account"}</strong>
              <span>{user?.email || "Signed in"}</span>
            </div>
            <button type="button" className="icon-btn" onClick={toggleTheme} aria-label="Toggle theme">
              {mode === "dark" ? <SunMedium size={18} /> : <Moon size={18} />}
            </button>
          </div>

          <button type="button" className="app-sidebar__logout" onClick={logout}>
            <LogOut size={16} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <div className={`app-drawer ${drawerOpen ? "is-open" : ""}`} aria-hidden={!drawerOpen}>
        <button type="button" className="app-drawer__backdrop" onClick={() => setDrawerOpen(false)} />
        <div className="app-drawer__panel">
          <div className="app-drawer__header">
            <div>
              <strong>SwasthaParivar</strong>
              <small>Household care navigation</small>
            </div>
            <button type="button" className="icon-btn" onClick={() => setDrawerOpen(false)} aria-label="Close navigation">
              <ChevronRight size={18} />
            </button>
          </div>

          <label className="app-drawer__scope">
            <span>Care scope</span>
            <select
              value={memberScope}
              onChange={(event) => handleScopeChange(event.target.value)}
            >
              <option value="family">All family</option>
              {selfMember ? <option value="self">My profile</option> : null}
              {members.filter(member => member._id !== selfMember?._id || selectedMember?._id === member._id && activeView !== "self").map((member) => (
                <option key={member._id} value={member._id}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>

          <nav className="app-drawer__links">
            {allAppLinks.map((item) => {
              const active =
                location.pathname === item.path ||
                (item.path !== "/dashboard" && location.pathname.startsWith(`${item.path}/`));
              const Icon = item.icon;

              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`app-drawer__link ${active ? "is-active" : ""}`}
                  onClick={() => setDrawerOpen(false)}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="app-drawer__footer">
            <Button
              variant="ghost"
              leftIcon={<CircleHelp size={16} />}
              onClick={() => {
                setGuideOpen(true);
                setDrawerOpen(false);
              }}
              fullWidth
            >
              How to use
            </Button>
            {pushStatus !== "subscribed" && (
              <Button 
                variant={pushStatus === "denied" ? "ghost" : "secondary"} 
                leftIcon={<BellRing size={16} />} 
                onClick={handleSubscribePush} 
                fullWidth
                disabled={pushStatus === "denied"}
              >
                {pushStatus === "denied" ? "Notifications blocked" : "Enable notifications"}
              </Button>
            )}
            <Button variant="ghost" onClick={toggleTheme} fullWidth>
              Switch to {mode === "dark" ? "light" : "dark"} mode
            </Button>
            <div className="app-drawer__profile">
              <ProfileAvatar name={user?.fullName} src={user?.avatarUrl} size="md" />
              <div>
                <strong>{user?.fullName || "Family account"}</strong>
                <span>{user?.email || "Signed in"}</span>
              </div>
            </div>
            <button type="button" className="app-sidebar__logout" onClick={logout}>
              <LogOut size={16} />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </div>

      <nav className="mobile-tabbar" aria-label="Mobile application navigation">
        {primaryLinks.map((item) => {
          const Icon = item.icon;
          const active = currentPrimary === item.path;

          return (
            <Link
              key={item.path}
              to={item.path}
              className={`mobile-tabbar__link ${active ? "is-active" : ""}`}
              aria-current={active ? "page" : undefined}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <Modal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        title="How to use SwasthaParivar"
        description="A quick guide to getting the most useful reminders, reports, remedies, and AI support."
        size="md"
        className="app-guide-modal"
        footer={
          <Button variant="primary" rightIcon={<ArrowRight size={16} />} onClick={() => setGuideOpen(false)}>
            Get Started
          </Button>
        }
      >
        <div className="app-guide">
          <div className="app-guide__grid">
            {howToUseSteps.map((step, index) => {
              const StepIcon = guideStepIcons[index] || ShieldCheck;

              return (
                <article key={step.title} className="app-guide__card card">
                  <div className="app-guide__card-top">
                    <span className="app-guide__icon">
                      <StepIcon size={18} />
                    </span>
                    <span className="app-guide__step">Step {index + 1}</span>
                  </div>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </article>
              );
            })}
          </div>
          <div className="app-guide__note">
            <CircleHelp size={16} />
            <span>{howToUseNote}</span>
          </div>
        </div>
      </Modal>
    </>
  );
};

export default Navigation;
