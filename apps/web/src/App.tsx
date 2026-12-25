import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { HomePage } from "./pages/HomePage";
import { AuthPage } from "./pages/AuthPage";
import { QuizEditorPage } from "./pages/QuizEditorPage";
import { HostPage } from "./pages/HostPage";
import { PlayPage } from "./pages/PlayPage";
import { HistoryPage } from "./pages/HistoryPage";

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<AuthPage initialMode="login" />} />
          <Route path="/signup" element={<AuthPage initialMode="register" />} />
          <Route path="/create" element={<QuizEditorPage mode="mcq" />} />
          <Route path="/create-poll" element={<QuizEditorPage mode="poll" />} />
          <Route path="/edit/:id" element={<QuizEditorPage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/host/:code" element={<HostPage />} />
          <Route path="/play" element={<PlayPage />} />
          <Route path="/play/:code" element={<PlayPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
