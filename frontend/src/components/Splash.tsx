import { BrandMark } from "./Brand";

export function Splash() {
  return (
    <div class="splash" role="status" aria-live="polite">
      <BrandMark size={54} />
      <span class="spinner" aria-hidden="true" />
      <span>Cargando ACNube…</span>
    </div>
  );
}

