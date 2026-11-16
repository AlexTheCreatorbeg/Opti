// Opti's mark: a ring with an off-centre ring inside it (the logo Alan drew),
// in white on the blue-cyan gradient tile.
export const LOGO_PATH =
  "M45 0a45 45 0 1 0 0 90a45 45 0 1 0 0-90Z" +
  "M49.5 5a36 36 0 1 0 0 72a36 36 0 1 0 0-72Z" +
  "M49.5 13.5a27.5 27.5 0 1 0 0 55a27.5 27.5 0 1 0 0-55Z" +
  "M49.5 27.5a13.5 13.5 0 1 0 0 27a13.5 13.5 0 1 0 0-27Z";

export default function Logo() {
  return (
    <div className="brand">
      <span className="logo" aria-hidden="true"><svg viewBox="0 0 90 90"><path d={LOGO_PATH} fillRule="evenodd" fill="currentColor" /></svg></span>
      <b>opti</b>
    </div>
  );
}
