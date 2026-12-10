import React from "react";
import AppRoutes from "./routes/AppRoutes";
import { AuthProvider } from "./context/AuthContext";
import { ModeProvider } from "./context/ModeContext";
import "./App.css";

function App() {
  return (
    <AuthProvider>
      <ModeProvider>
        <AppRoutes />
      </ModeProvider>
    </AuthProvider>
  );
}

export default App;