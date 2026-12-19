import { A, useNavigate } from "@solidjs/router";
import { createEffect, createSignal, Show } from "solid-js";

import { api, getErrorMessage } from "../api";
import { useAuth } from "../auth";
import { AuthLayout } from "../components/AuthLayout";
import { Icon } from "../components/Icon";

export function LoginPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = createSignal("");
  const [password, setPassword] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);

  createEffect(() => {
    if (auth.ready() && auth.user()) navigate("/drive", { replace: true });
  });

  const handleSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (busy()) return;

    const cleanEmail = email().trim();
    if (!cleanEmail || !password()) {
      setError("Escribe tu correo y tu contraseña.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const response = await api.login({ email: cleanEmail, password: password() });
      auth.setUser(response.user);
      navigate("/drive", { replace: true });
    } catch (loginError) {
      setError(getErrorMessage(loginError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="QUÉ BUENO VERTE"
      title="Te damos la bienvenida"
      subtitle="Inicia sesión para volver a tus archivos."
    >
      <form class="auth-form" onSubmit={handleSubmit} novalidate>
        <label class="field">
          <span class="field-label">Correo electrónico</span>
          <input
            class="text-input"
            type="email"
            name="email"
            autocomplete="email"
            inputmode="email"
            placeholder="tu@correo.com"
            value={email()}
            onInput={(event) => setEmail(event.currentTarget.value)}
            disabled={busy()}
            maxlength="254"
            autofocus
          />
        </label>

        <label class="field">
          <span class="field-label">Contraseña</span>
          <input
            class="text-input"
            type="password"
            name="password"
            autocomplete="current-password"
            placeholder="Tu contraseña"
            value={password()}
            onInput={(event) => setPassword(event.currentTarget.value)}
            disabled={busy()}
            maxlength="128"
          />
        </label>

        <Show when={error()}>
          {(message) => (
            <div class="form-error" role="alert">
              <Icon name="alert" size={18} />
              <span>{message()}</span>
            </div>
          )}
        </Show>

        <button
          type="submit"
          class="button button-primary button-large auth-submit"
          disabled={busy()}
        >
          <Show when={busy()} fallback={<>Entrar a mi nube <Icon name="chevronRight" size={18} /></>}>
            <span class="spinner spinner-small" aria-hidden="true" />
            Entrando…
          </Show>
        </button>
      </form>

      <p class="auth-switch">
        ¿Todavía no tienes cuenta? <A href="/register">Crea tu espacio</A>
      </p>
    </AuthLayout>
  );
}

