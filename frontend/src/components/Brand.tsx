interface BrandMarkProps {
  size?: number;
}

export function BrandMark(props: BrandMarkProps) {
  const size = () => `${props.size ?? 40}px`;
  return (
    <span class="brand-mark" style={{ width: size(), height: size() }} aria-hidden="true">
      <svg viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path
          d="M11.6 29.5a7 7 0 0 1-1-13.93A9.6 9.6 0 0 1 29.2 17a6.25 6.25 0 0 1-.6 12.5Z"
          fill="currentColor"
        />
        <path
          d="M15.7 25.1 20 20.5l4.3 4.6M20 20.5v9"
          stroke="#1769ff"
          stroke-width="2.2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </span>
  );
}

interface BrandProps {
  light?: boolean;
}

export function Brand(props: BrandProps) {
  return (
    <div class="brand" classList={{ "brand-light": props.light }}>
      <BrandMark />
      <span class="brand-word">ACNube</span>
    </div>
  );
}

