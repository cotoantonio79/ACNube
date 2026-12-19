import { A, Route, Router, useNavigate } from "@solidjs/router";
import { createEffect } from "solid-js";

import { AuthProvider, useAuth } from "./auth";
import { BrandMark } from "./components/Brand";
import { Splash } from "./components/Splash";
import { DrivePage } from "./pages/Drive";
import { LoginPage } from "./pages/Login";
import { RegisterPage } from "./pages/Register";

function HomeRedirect() {
  const auth = useAuth();
  const navigate = useNavigate();

  createEffect(() => {
    if (auth.ready()) {
      navigate(auth.user() ? "/drive" : "/login", { replace: true });
    }
  });
  return <Splash />;
}

function NotFoundPage() {
  return (
    <main class="not-found">
      <BrandMark size={54} />
      <span class="eyebrow">ERROR 404</span>
      <h1>Esta nube no tiene esa página</h1>
      <p>Puede que el enlace haya cambiado o que la carpeta ya no exista.</p>
      <A class="button button-primary" href="/">
        Volver a ACNube
      </A>
    </main>
  );
}

export function App() {
  return (
    <AuthProvider>
      <Router>
        <Route path="/" component={HomeRedirect} />
        <Route path="/login" component={LoginPage} />
        <Route path="/register" component={RegisterPage} />
        <Route path="/drive" component={DrivePage} />
        <Route path="/drive/:folderId" component={DrivePage} />
        <Route path="*" component={NotFoundPage} />
      </Router>
    </AuthProvider>
  );
}

