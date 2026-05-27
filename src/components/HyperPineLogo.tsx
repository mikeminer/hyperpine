type HyperPineLogoProps = {
  className?: string;
  showText?: boolean;
  tagline?: string;
};

export default function HyperPineLogo({ className = "", showText = true, tagline }: HyperPineLogoProps) {
  return (
    <span className={`hyperpine-logo ${className}`}>
      <svg
        aria-hidden="true"
        className="hyperpine-logo-mark"
        fill="none"
        viewBox="0 0 64 64"
        xmlns="http://www.w3.org/2000/svg"
      >
        <rect className="hyperpine-logo-bg" height="56" rx="12" width="56" x="4" y="4" />
        <path
          className="hyperpine-logo-pine"
          d="M32 9L47 29H39L52 47H37V55H27V47H12L25 29H17L32 9Z"
        />
        <path className="hyperpine-logo-h" d="M23 20V43M41 20V43M23 32H41" />
        <path className="hyperpine-logo-trace" d="M15 46L24 38L31 42L43 26L50 30" />
        <circle className="hyperpine-logo-node node-a" cx="15" cy="46" r="2.6" />
        <circle className="hyperpine-logo-node node-b" cx="43" cy="26" r="2.6" />
        <circle className="hyperpine-logo-node node-c" cx="50" cy="30" r="2.6" />
      </svg>
      {showText ? (
        <span className="hyperpine-logo-copy">
          <span className="hyperpine-logo-word">HyperPine</span>
          {tagline ? <span className="hyperpine-logo-tagline">{tagline}</span> : null}
        </span>
      ) : null}
    </span>
  );
}
