import React from "react";
import { Navigate } from "react-router-dom";
import { useMode } from "../context/ModeContext";

function ModeRoute({ allowedMode, redirectTo = "/", children }) {
  const { mode } = useMode();

  if (allowedMode && mode !== allowedMode) {
    return <Navigate to={redirectTo} replace />;
  }

  return children;
}

export default ModeRoute;
