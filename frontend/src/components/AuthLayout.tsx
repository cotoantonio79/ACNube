import type { JSX } from "solid-js";

import { Brand } from "./Brand";
import { Icon } from "./Icon";

interface AuthLayoutProps {
  eyebrow: string;
  title: string;
  subtitle: string;
  children: JSX.Element;
}

export function AuthLayout(props: AuthLayoutProps) {
  return (
    <div class="auth-page">
      <aside class="auth-showcase">
        <div class="showcase-glow showcase-glow-one" aria-hidden="true" />
        <div class="showcase-glow showcase-glow-two" aria-hidden="true" />

        <Brand light />

        <div class="showcase-copy">
          <span class="showcase-eyebrow">TU ESPACIO EN LA NUBE</span>
          <h2>
            Tus archivos,
            <br />
            siempre a mano.
          </h2>
          <p>
            Guarda, organiza y encuentra lo importante desde un lugar tan tuyo
            como tu propia nube.
          </p>

          <ul class="showcase-features">
            <li>
              <span class="feature-icon">
                <Icon name="folder" size={18} />
              </span>
              <div>
                <strong>Todo en su sitio</strong>
                <small>Carpetas claras para cada proyecto.</small>
              </div>
            </li>
            <li>
              <span class="feature-icon">
                <Icon name="shield" size={18} />
              </span>
              <div>
                <strong>Tu espacio, privado</strong>
                <small>Solo tú puedes ver y gestionar tus archivos.</small>
              </div>
            </li>
            <li>
              <span class="feature-icon">
                <Icon name="sparkles" size={18} />
              </span>
              <div>
                <strong>Ligero y directo</strong>
                <small>Sin rodeos: sube, descarga y sigue.</small>
              </div>
            </li>
          </ul>
        </div>

        <div class="showcase-art" aria-hidden="true">
          <span class="art-orbit" />
          <div class="art-card art-folder">
            <span class="art-card-icon folder-art">
              <Icon name="folder" size={22} />
            </span>
            <div>
              <strong>Documentos</strong>
              <small>Todo ordenado</small>
            </div>
            <span class="art-check">
              <Icon name="check" size={13} />
            </span>
          </div>
          <div class="art-card art-cloud">
            <span class="art-card-icon cloud-art">
              <Icon name="drive" size={22} />
            </span>
            <div>
              <strong>En tu nube</strong>
              <small>Disponible cuando quieras</small>
            </div>
          </div>
          <span class="art-dot art-dot-one" />
          <span class="art-dot art-dot-two" />
        </div>

        <p class="showcase-foot">
          Tus archivos viven en tu propio espacio, dentro de este proyecto.
        </p>
      </aside>

      <main class="auth-panel">
        <div class="auth-mobile-brand">
          <Brand />
        </div>
        <section class="auth-card">
          <header class="auth-heading">
            <span class="eyebrow">{props.eyebrow}</span>
            <h1>{props.title}</h1>
            <p>{props.subtitle}</p>
          </header>
          {props.children}
        </section>
        <p class="auth-copyright">© {new Date().getFullYear()} ACNube</p>
      </main>
    </div>
  );
}

