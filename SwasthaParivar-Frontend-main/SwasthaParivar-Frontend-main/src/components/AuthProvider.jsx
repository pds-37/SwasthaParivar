import { unsubscribePush } from "../hooks/usePush";
import React, { useEffect, useReducer, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { clearSessionData } from "../lib/swr-cache";
import api from "../lib/api";
import { AuthContext } from "./auth-context";
import { identifyAnalyticsUser, resetAnalytics } from "../utils/analytics";

const parseStoredUser = () => {
  const storedUser = localStorage.getItem("user");

  if (!storedUser) {
    return { user: null };
  }

  try {
    return {
      user: JSON.parse(storedUser),
    };
  } catch {
    localStorage.removeItem("user");
    return { user: null };
  }
};

const authReducer = (state, action) => {
  switch (action.type) {
    case "AUTH_SET":
      return {
        ...state,
        user: action.payload.user,
        token: null,
      };
    case "AUTH_CLEAR":
      return {
        ...state,
        user: null,
        token: null,
      };
    case "AUTH_LOADING":
      return {
        ...state,
        loading: action.payload,
      };
    default:
      return state;
  }
};

const SESSION_BOOTSTRAP_DELAYS_MS = [0, 1200, 2200, 3500, 5000, 7000];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isRecoverableBootstrapError = (error) => {
  const status = error?.status || error?.response?.status;

  return (
    status === undefined ||
    status === null ||
    status === 408 ||
    status === 425 ||
    status === 429 ||
    status >= 500
  );
};

export const AuthProvider = ({ children }) => {
  const [state, dispatch] = useReducer(authReducer, null, () => {
    const stored = parseStoredUser();
    return {
      user: stored.user,
      token: null,
      loading: true,
    };
  });
  const navigate = useNavigate();
  const authActionVersion = useRef(0);

  useEffect(() => {
    let cancelled = false;
    localStorage.removeItem("swastha-swr-cache");
    const onStorage = (event) => {
      if (event.key !== "user") return;
      const previousId = event.oldValue && JSON.parse(event.oldValue)?.id;
      if (previousId !== parseStoredUser().user?.id) window.location.reload();
    };
    window.addEventListener("storage", onStorage);

    const bootstrap = async () => {
      const bootstrapVersion = authActionVersion.current;
      const shouldIgnore = () => cancelled || authActionVersion.current !== bootstrapVersion;
      dispatch({ type: "AUTH_LOADING", payload: true });

      const hasStoredUser = Boolean(parseStoredUser().user);

      for (let attempt = 0; attempt < SESSION_BOOTSTRAP_DELAYS_MS.length; attempt += 1) {
        if (shouldIgnore()) {
          return;
        }

        if (attempt > 0) {
          await sleep(SESSION_BOOTSTRAP_DELAYS_MS[attempt]);
          if (shouldIgnore()) {
            return;
          }
        }

        try {
          const data = await api.get("/auth/session", { skipAuth: true });
          if (shouldIgnore()) return;
          if (data?.user) {
            if (parseStoredUser().user?.id !== data.user.id) clearSessionData();
            localStorage.removeItem("token");
            localStorage.setItem("user", JSON.stringify(data.user));
            dispatch({
              type: "AUTH_SET",
              payload: {
                user: data.user,
              },
            });
          }
          dispatch({ type: "AUTH_LOADING", payload: false });
          return;
        } catch (error) {
          if (shouldIgnore()) return;
          if (
            isRecoverableBootstrapError(error) &&
            hasStoredUser &&
            attempt < SESSION_BOOTSTRAP_DELAYS_MS.length - 1
          ) {
            continue;
          }

          clearSessionData();
          dispatch({ type: "AUTH_CLEAR" });
          dispatch({ type: "AUTH_LOADING", payload: false });

          return;
        }
      }
    };

    bootstrap();

    return () => {
      cancelled = true;
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  useEffect(() => {
    if (state.user?.id) {
      identifyAnalyticsUser(state.user);
      return;
    }

    resetAnalytics();
  }, [state.user]);

  const resolveRedirectPath = (value) =>
    typeof value === "string" && value.startsWith("/") ? value : "/dashboard";

  const setAuthenticatedState = (data) => {
    clearSessionData();
    localStorage.setItem("user", JSON.stringify(data.user));
    dispatch({
      type: "AUTH_SET",
      payload: {
        user: data.user,
      },
    });
    dispatch({ type: "AUTH_LOADING", payload: false });
  };

  const updateUser = (nextUserOrUpdater) => {
    const nextUser =
      typeof nextUserOrUpdater === "function"
        ? nextUserOrUpdater(state.user)
        : {
            ...(state.user || {}),
            ...(nextUserOrUpdater || {}),
          };

    if (!nextUser) {
      return;
    }

    localStorage.setItem("user", JSON.stringify(nextUser));
    dispatch({
      type: "AUTH_SET",
      payload: {
        user: nextUser,
      },
    });
  };

  const login = async (credentials, options = {}) => {
    authActionVersion.current += 1;
    dispatch({ type: "AUTH_LOADING", payload: false });
    try {
      const data = await api.post("/auth/login", credentials);
      setAuthenticatedState(data);
      navigate(resolveRedirectPath(options.redirectTo), { replace: true });
    } catch (error) {
      console.error("Login failed", error);
      throw error; 
    }
  };

  const signup = async (userData, options = {}) => {
    authActionVersion.current += 1;
    dispatch({ type: "AUTH_LOADING", payload: false });
    try {
      const data = await api.post("/auth/signup", userData);
      setAuthenticatedState(data);
      navigate(resolveRedirectPath(options.redirectTo), { replace: true });
    } catch (error) {
      console.error("Signup failed", error);
      throw error;
    }
  };

  const logout = async () => {
    authActionVersion.current += 1;
    await unsubscribePush().catch(() => {});
    try {
      await api.post("/auth/logout", {}, { skipAuth: true });
    } catch {
      // Clear client state even if the request fails.
    }

    clearSessionData();
    resetAnalytics();
    dispatch({ type: "AUTH_CLEAR" });
    navigate("/");
  };

  return (
    <AuthContext.Provider
      value={{
        user: state.user,
        token: state.token,
        isAuthenticated: Boolean(state.user),
        loading: state.loading,
        login,
        signup,
        logout,
        updateUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
