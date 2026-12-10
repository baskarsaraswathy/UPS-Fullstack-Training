import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { clearUserCache, getAdminMe, getUserById } from "../services/api";

const AuthContext = createContext({
  user: null,
  session: null,
  loading: true,
  role: "USER",
  isAdmin: false,
  signOut: async () => {},
});

function extractMetadataRole(authUser) {
  const raw =
    authUser?.app_metadata?.role ||
    authUser?.user_metadata?.role ||
    "";
  return String(raw).trim().toUpperCase();
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [session, setSession] = useState(null);
  const [role, setRole] = useState("USER");
  const [loading, setLoading] = useState(true);
  const resolvedUserIdRef = useRef(null);
  const inFlightRoleRef = useRef(null);

  useEffect(() => {
    let mounted = true;

    const resolveSessionAndRole = async (nextSession) => {
      const nextUser = nextSession?.user ?? null;
      if (!mounted) return;
      setSession(nextSession ?? null);
      setUser(nextUser);

      if (!nextUser?.id) {
        resolvedUserIdRef.current = null;
        inFlightRoleRef.current = null;
        setRole("USER");
        setLoading(false);
        return;
      }

      if (resolvedUserIdRef.current === nextUser.id) {
        setLoading(false);
        return;
      }

      if (inFlightRoleRef.current?.userId === nextUser.id) {
        await inFlightRoleRef.current.promise;
        return;
      }

      const metaRole = extractMetadataRole(nextUser);
      if (metaRole === "ADMIN") {
        setRole("ADMIN");
      }

      const lookupPromise = (async () => {
        let resolvedRole = metaRole || "USER";
        try {
          const profile = await getUserById(nextUser.id);
          const dbRole = String(profile?.role || "").trim().toUpperCase();
          if (dbRole) {
            resolvedRole = dbRole;
          }
        } catch {
          if (resolvedRole !== "ADMIN") {
            try {
              const adminInfo = await getAdminMe();
              if (String(adminInfo?.role || "").trim().toUpperCase() === "ADMIN") {
                resolvedRole = "ADMIN";
              }
            } catch {
              // Non-admin or unavailable; keep resolvedRole
            }
          }
        }

        if (mounted) {
          resolvedUserIdRef.current = nextUser.id;
          setRole(resolvedRole || "USER");
          setLoading(false);
        }
      })().finally(() => {
        if (inFlightRoleRef.current?.userId === nextUser.id) {
          inFlightRoleRef.current = null;
        }
      });

      inFlightRoleRef.current = { userId: nextUser.id, promise: lookupPromise };
      await lookupPromise;
    };

    supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
      resolveSessionAndRole(initialSession);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === "TOKEN_REFRESHED" && resolvedUserIdRef.current === nextSession?.user?.id) {
        setSession(nextSession ?? null);
        return;
      }
      resolveSessionAndRole(nextSession);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const signOut = async () => {
    resolvedUserIdRef.current = null;
    inFlightRoleRef.current = null;
    clearUserCache();
    await supabase.auth.signOut();
    setUser(null);
    setSession(null);
    setRole("USER");
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        loading,
        role,
        isAdmin: String(role || "").toUpperCase() === "ADMIN",
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

export default AuthContext;
