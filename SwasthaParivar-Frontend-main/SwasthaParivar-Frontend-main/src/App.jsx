import React, { Suspense, lazy, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import { SWRConfig } from "swr";

import Navigation from "./components/Navigation";
import { AuthProvider } from "./components/AuthProvider";
import ErrorBoundary from "./components/ErrorBoundary";
import FloatingAIButton from "./components/FloatingAIButton";
import OnboardingWizard from "./components/onboarding/OnboardingWizard";
import PageSkeleton from "./components/PageSkeleton";
import UpgradePrompt from "./components/common/UpgradePrompt";
import InstallPrompt from "./components/common/InstallPrompt";
import { useAuth } from "./components/auth-context";
import { AppThemeProvider } from "./context/ThemeContext";
import { FamilyStoreProvider } from "./store/family-store";
import { UIStoreProvider } from "./store/ui-store";
import { initAnalytics, trackEvent } from "./utils/analytics";
import { sessionCache } from "./lib/swr-cache";
import { PERMISSIONS, hasPermission } from "./lib/permissions";

const Auth = lazy(() => import("./pages/Auth"));
const Landing = lazy(() => import("./pages/Landing"));
const Privacy = lazy(() => import("./pages/Privacy"));
const Terms = lazy(() => import("./pages/Terms"));
const Pricing = lazy(() => import("./pages/Pricing"));
const JoinFamily = lazy(() => import("./pages/JoinFamily"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const HealthMonitor = lazy(() => import("./pages/HealthMonitor"));
const FamilyMembers = lazy(() => import("./pages/FamilyMembers"));
const MemberProfile = lazy(() => import("./pages/MemberProfile"));
const Reports = lazy(() => import("./pages/Reports"));
const Remedies = lazy(() => import("./pages/remedies.jsx"));
const AIChat = lazy(() => import("./pages/AIChat"));
const AIIntelligence = lazy(() => import("./pages/AIIntelligence"));
const HealthTimeline = lazy(() => import("./pages/HealthTimeline"));
const DistrictCommandCenter = lazy(() => import("./pages/DistrictCommandCenter"));
const AshaWorkerPortal = lazy(() => import("./pages/AshaWorkerPortal"));
const Reminders = lazy(() => import("./pages/Reminders"));
const Settings = lazy(() => import("./pages/Settings"));
const PublicRemedyLibrary = lazy(() => import("./pages/PublicRemedyLibrary"));
const PublicRemedyDetail = lazy(() => import("./pages/PublicRemedyDetail"));
const PublicGuide = lazy(() => import("./pages/PublicGuide"));
const MotionDiv = motion.div;

const RoleProtectedRoute = ({ permission, children }) => {
  const { user, loading } = useAuth();
  if (loading) return <PageSkeleton />;
  if (!user || !hasPermission(user, permission)) return <Navigate to="/dashboard" replace />;
  return children;
};

const RouteScreen = ({ page, componentProps }) => {
  const location = useLocation();
  const Page = page;

  useEffect(() => {
    trackEvent("$pageview", {
      path: location.pathname,
    });
  }, [location.pathname]);

  return (
    <ErrorBoundary resetKey={location.pathname}>
      <Suspense fallback={<PageSkeleton />}>
        <MotionDiv
          key={location.pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.3, ease: "easeOut" }}
          style={{ width: "100%", flex: 1, display: "flex", flexDirection: "column" }}
        >
          <Page {...componentProps} />
        </MotionDiv>
      </Suspense>
    </ErrorBoundary>
  );
};

const ProtectedLayout = ({ children }) => {
  const { user, loading, updateUser } = useAuth();
  const location = useLocation();
  const showOnboarding = Boolean(user && !user.onboardingComplete);

  if (loading) return <PageSkeleton />;
  if (!user) {
    const redirectTo = `/auth?mode=signin&from=${encodeURIComponent(
      `${location.pathname}${location.search}${location.hash}`
    )}`;
    return <Navigate to={redirectTo} replace />;
  }

  return (
    <FamilyStoreProvider>
      <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
        <Navigation />
        <main className="app-main-shell">{children}</main>
        <FloatingAIButton />
        <OnboardingWizard
          open={showOnboarding}
          onComplete={(updatedUser) => {
            updateUser(updatedUser || { onboardingComplete: true });
          }}
        />
      </div>
    </FamilyStoreProvider>
  );
};

const GuestOnlyRoute = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading && user) return <PageSkeleton />;
  if (user) return <Navigate to="/dashboard" replace />;
  return children;
};

const AuthEntryRoute = ({ children }) => {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const hasExplicitIntent = Boolean(
    params.get("mode") || params.get("from") || params.get("authError")
  );

  if (!hasExplicitIntent) {
    return <Navigate to="/" replace />;
  }

  return children;
};

const AppRoutes = () => {
  return (
    <Routes>
      <Route path="/" element={<RouteScreen page={Landing} />} />
      <Route path="/privacy" element={<RouteScreen page={Privacy} />} />
      <Route path="/terms" element={<RouteScreen page={Terms} />} />
      <Route path="/pricing" element={<RouteScreen page={Pricing} />} />
      <Route path="/remedy-library" element={<RouteScreen page={PublicRemedyLibrary} />} />
      <Route path="/remedy-library/:sectorId" element={<RouteScreen page={PublicRemedyLibrary} />} />
      <Route path="/remedy/:id" element={<RouteScreen page={PublicRemedyDetail} />} />
      <Route path="/family-health-records" element={<RouteScreen page={PublicGuide} />} />
      <Route path="/family-medication-reminders" element={<RouteScreen page={PublicGuide} />} />
      <Route path="/join/:code" element={<RouteScreen page={JoinFamily} />} />
      <Route
        path="/auth"
        element={
          <GuestOnlyRoute>
            <AuthEntryRoute>
              <RouteScreen page={Auth} />
            </AuthEntryRoute>
          </GuestOnlyRoute>
        }
      />
      <Route
        path="/dashboard"
        element={
          <ProtectedLayout>
            <RouteScreen page={Dashboard} />
          </ProtectedLayout>
        }
      />
      <Route
        path="/family"
        element={
          <ProtectedLayout>
            <RouteScreen page={FamilyMembers} />
          </ProtectedLayout>
        }
      />
      <Route
        path="/family/:id"
        element={
          <ProtectedLayout>
            <RouteScreen page={MemberProfile} />
          </ProtectedLayout>
        }
      />
      <Route
        path="/health"
        element={
          <ProtectedLayout>
            <RouteScreen page={HealthMonitor} />
          </ProtectedLayout>
        }
      />
      <Route
        path="/health/:id"
        element={
          <ProtectedLayout>
            <RouteScreen page={HealthMonitor} />
          </ProtectedLayout>
        }
      />
      <Route
        path="/reports"
        element={
          <ProtectedLayout>
            <RouteScreen page={Reports} />
          </ProtectedLayout>
        }
      />
      <Route
        path="/remedies"
        element={
          <ProtectedLayout>
            <RouteScreen page={Remedies} />
          </ProtectedLayout>
        }
      />
      <Route
        path="/health/timeline"
        element={<ProtectedLayout><RouteScreen page={HealthTimeline} /></ProtectedLayout>}
      />
      <Route
        path="/ai/intelligence"
        element={<ProtectedLayout><RouteScreen page={AIIntelligence} /></ProtectedLayout>}
      />
      <Route
        path="/command-center"
        element={<ProtectedLayout><RoleProtectedRoute permission={PERMISSIONS.DISTRICT_OVERVIEW}><RouteScreen page={DistrictCommandCenter} /></RoleProtectedRoute></ProtectedLayout>}
      />
      <Route
        path="/asha-portal"
        element={<ProtectedLayout><RoleProtectedRoute permission={PERMISSIONS.SURVEY_SUBMIT}><RouteScreen page={AshaWorkerPortal} /></RoleProtectedRoute></ProtectedLayout>}
      />
      <Route
        path="/ai-chat"
        element={
          <ProtectedLayout>
            <RouteScreen page={AIChat} />
          </ProtectedLayout>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedLayout>
            <RouteScreen page={Settings} />
          </ProtectedLayout>
        }
      />
      <Route
        path="/reminders"
        element={
          <ProtectedLayout>
            <RouteScreen page={Reminders} />
          </ProtectedLayout>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

const AccountScope = ({ children }) => {
  const { user } = useAuth();
  return (
    <SWRConfig key={user?.id || "guest"} value={{ provider: sessionCache, revalidateOnFocus: true, shouldRetryOnError: false }}>
      <UIStoreProvider>{children}</UIStoreProvider>
    </SWRConfig>
  );
};

const App = () => {
  const [upgradePrompt, setUpgradePrompt] = useState({
    open: false,
    feature: "",
  });
  const [isOffline, setIsOffline] = useState(!navigator.onLine);

  useEffect(() => {
    initAnalytics();
  }, []);

  useEffect(() => {
    const handleShowUpgradePrompt = (event) => {
      setUpgradePrompt({
        open: true,
        feature: event?.detail?.feature || "",
      });
    };

    window.addEventListener("show-upgrade-prompt", handleShowUpgradePrompt);
    
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("show-upgrade-prompt", handleShowUpgradePrompt);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return (
    <AppThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <AccountScope>
              {isOffline && (
                <div className="offline-banner">
                  <div className="offline-banner__content">
                    <span>Offline. Reconnect to load or save changes.</span>
                  </div>
                </div>
              )}
              <AppRoutes />
              <UpgradePrompt
                open={upgradePrompt.open}
                featureName={upgradePrompt.feature}
                onClose={() => setUpgradePrompt({ open: false, feature: "" })}
              />
              <InstallPrompt />
              <Toaster position="top-right" toastOptions={{ duration: 3200 }} />
          </AccountScope>
        </AuthProvider>
      </BrowserRouter>
    </AppThemeProvider>
  );
};

export default App;
