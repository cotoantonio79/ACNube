import { A, useNavigate } from "@solidjs/router";
import { createEffect, createSignal, Show } from "solid-js";

import { api, getErrorMessage } from "../api";
import { useAuth } from "../auth";
import { AuthLayout } from "../components/AuthLayout";
import { Icon } from "../components/Icon";

export function RegisterPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = createSignal("");
  const [email, setEmail] = createSignal("");
  const [password, setPassword] = createSignal("");
  const [confirmation, setConfirmation] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);

  createEffect(() => {
    if (auth.ready() && auth.user()) navigate("/drive", { replace: true });
  });

  const handleSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (busy()) return;

    const name = displayName().trim();
    const cleanEmail = email().trim();
    if (!name) {
      setError("Escribe el nombre que quieres mostrar.");
      return;
    }
    if (!cleanEmail) {
      setError("Escribe tu correo electrónico.");
      return;
    }
    if (password().length < 8) {
      setError("La contraseña debe tener al menos 8 caracteres.");
      return;
    }
    if (password() !== confirmation()) {
      setError("Las contraseñas no coinciden.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const response = await api.register({
        email: cleanEmail,
        display_name: name,
        password: password(),
      });
      auth.setUser(response.user);
      navigate("/drive", { replace: true });
    } catch (registerError) {
      setError(getErrorMessage(registerError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="EMPIEZA POR AQUÍ"
      title="Crea tu espacio"
      subtitle="Tu propia nube, lista en menos de un minuto."
    >
      <form class="auth-form" onSubmit={handleSubmit} novalidate>
        <label class="field">
          <span class="field-label">Nombre visible</span>
          <input
            class="text-input"
            type="text"
            name="name"
            autocomplete="name"
            placeholder="¿Cómo te llamas?"
            value={displayName()}
            onInput={(event) => setDisplayName(event.currentTarget.value)}
            disabled={busy()}
            maxlength="80"
            autofocus
          />
        </label>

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
          />
        </label>

        <div class="field-pair">
          <label class="field">
            <span class="field-label">Contraseña</span>
            <input
              class="text-input"
              type="password"
              name="password"
              autocomplete="new-password"
              placeholder="Mínimo 8 caracteres"
              value={password()}
              onInput={(event) => setPassword(event.currentTarget.value)}
              disabled={busy()}
              maxlength="128"
            />
          </label>
          <label class="field">
            <span class="field-label">Repite la contraseña</span>
            <input
              class="text-input"
              type="password"
              name="confirmation"
              autocomplete="new-password"
              placeholder="Escríbela de nuevo"
              value={confirmation()}
              onInput={(event) => setConfirmation(event.currentTarget.value)}
              disabled={busy()}
              maxlength="128"
            />
          </label>
        </div>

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
          <Show
            when={busy()}
            fallback={
              <>
                Crear mi espacio <Icon name="chevronRight" size={18} />
              </>
            }
          >
            <span class="spinner spinner-small" aria-hidden="true" />
            Creando tu espacio…
          </Show>
        </button>
      </form>

      <p class="auth-switch">
        ¿Ya tienes cuenta? <A href="/login">Inicia sesión</A>
      </p>
    </AuthLayout>
  );
}

