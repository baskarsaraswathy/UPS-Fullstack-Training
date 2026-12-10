import React, { createContext, useContext, useState } from "react";

const ModeContext = createContext({
  mode: "renting",
  setMode: () => {},
  toggleMode: () => {},
});

function getInitialMode() {
  try {
    const saved = localStorage.getItem("lendly_mode");
    if (saved === "renting" || saved === "lending") {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return "renting";
}

export function ModeProvider({ children }) {
  const [mode, setModeState] = useState(getInitialMode);

  const setMode = (nextMode) => {
    const valid = nextMode === "lending" ? "lending" : "renting";
    setModeState(valid);
    try {
      localStorage.setItem("lendly_mode", valid);
    } catch {
      // ignore storage errors
    }
  };

  const toggleMode = () => {
    setMode(mode === "renting" ? "lending" : "renting");
  };

  return (
    <ModeContext.Provider value={{ mode, setMode, toggleMode }}>
      {children}
    </ModeContext.Provider>
  );
}

export function useMode() {
  return useContext(ModeContext);
}

export default ModeContext;
