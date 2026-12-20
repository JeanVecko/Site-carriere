import type { GreetingFormat } from "../../lib/greetings";

// Style « Affiche » des souhaits : même design que les affiches d'offres (fond bleu nuit uni, sur-titre doré en capitales,
// titre en Space Grotesk, cases encadrées, liste à puces dorées, adresse du site en doré en pied d'affiche).
const BG = "#0b1f44";
const CARD = "#1c2d52";
const LINE = "rgba(255,255,255,0.14)";
const GOLD = "#f5b800";
const SOFT = "#c3cee4";

type PosterInput = {
  format: GreetingFormat;
  width: number;
  title: string;
  eyebrow: string;
  message: string;
  decor: string;
  stat: string;
  statLabel: string;
  points: string[];
  cta: string;
  url: string;
  logo: string | null;
  bodyFont: string;
  titleFont: string;
};

export function posterLayout(input: PosterInput) {
  const { format, width, title, eyebrow, message, decor, stat, statLabel, points, cta, url, logo, bodyFont, titleFont } = input;
  const wide = format === "wide";
  const story = format === "story";
  const square = format === "square";
  // Carré : moins de hauteur, tout est un peu plus petit ; horizontal : un peu plus grand.
  const k = wide ? 1.12 : square ? 0.86 : 1;
  const crowded = points.length > 0 || Boolean(stat);
  const base = title.length <= 16 ? 112 : title.length <= 24 ? 96 : title.length <= 34 ? 80 : 66;
  const titleSize = Math.round(base * k * (crowded ? 0.9 : 1));
  const messageSize = Math.round((message.length > 200 ? 30 : 34) * k * (crowded && square ? 0.9 : 1));
  const pointSize = Math.round(32 * k);
  const gap = Math.round((square ? 20 : 28) * k);

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: BG,
        color: "#ffffff",
        fontFamily: bodyFont,
        fontWeight: 500,
        // Vertical : les statuts WhatsApp et TikTok couvrent le haut et le bas de l'image.
        padding: story ? "170px 90px 340px" : wide ? "72px 110px" : square ? "56px 64px" : "64px 64px",
      }}
    >
      {/* En-tête : logo + nom, pastille dorée à droite */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          {logo && (
            <div style={{ display: "flex", background: "#ffffff", borderRadius: 16, padding: 6 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logo} width={Math.round(60 * k)} height={Math.round(60 * k)} alt="" />
            </div>
          )}
          <div style={{ display: "flex", fontSize: Math.round(34 * k), fontWeight: 700 }}>
            Carrières <span style={{ color: GOLD, marginLeft: 10 }}>RDC</span>
          </div>
        </div>
        {decor && (
          <div style={{ display: "flex", background: GOLD, color: BG, borderRadius: 999, padding: "10px 24px", fontSize: Math.round(24 * k), fontWeight: 700 }}>
            {decor.charAt(0) + decor.slice(1).toLowerCase()}
          </div>
        )}
      </div>

      {/* Contenu */}
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, justifyContent: "center", maxWidth: wide ? 1400 : width }}>
        {eyebrow && (
          <div style={{ display: "flex", color: GOLD, fontSize: Math.round(26 * k), fontWeight: 700, letterSpacing: 4, textTransform: "uppercase" }}>{eyebrow}</div>
        )}
        <div style={{ display: "flex", fontFamily: titleFont, fontSize: titleSize, fontWeight: 700, lineHeight: 1.04, letterSpacing: -titleSize * 0.02, marginTop: eyebrow ? Math.round(gap * 0.6) : 0 }}>
          {title}
        </div>
        {message && <div style={{ display: "flex", color: SOFT, fontSize: messageSize, lineHeight: 1.42, marginTop: gap }}>{message}</div>}

        {stat && (
          <div style={{ display: "flex", marginTop: gap + 6 }}>
            <div style={{ display: "flex", flexDirection: "column", background: CARD, border: `2px solid ${LINE}`, borderRadius: 20, padding: `${Math.round(18 * k)}px ${Math.round(26 * k)}px` }}>
              <div style={{ display: "flex", color: SOFT, fontSize: Math.round(22 * k) }}>{statLabel}</div>
              <div style={{ display: "flex", color: GOLD, fontFamily: titleFont, fontSize: Math.round(58 * k), fontWeight: 700, marginTop: 4 }}>{stat}</div>
            </div>
          </div>
        )}

        {points.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", marginTop: gap }}>
            {points.map((point) => (
              <div key={point} style={{ display: "flex", alignItems: "center", gap: 20, borderBottom: `2px solid ${LINE}`, padding: `${Math.round((square ? 13 : 17) * k)}px 0`, fontSize: pointSize, fontWeight: 700, lineHeight: 1.25 }}>
                <div style={{ display: "flex", flexShrink: 0, width: Math.round(14 * k), height: Math.round(14 * k), borderRadius: 999, background: GOLD }} />
                <div style={{ display: "flex", flex: 1 }}>{point}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pied : adresse du site en doré, phrase d'appel dans un encadré blanc */}
      <div style={{ display: "flex", flexDirection: story ? "column" : "row", alignItems: story ? "flex-start" : "center", justifyContent: "space-between", gap: 20 }}>
        <div style={{ display: "flex", color: GOLD, fontFamily: titleFont, fontSize: Math.round((url.length > 24 ? 34 : 40) * k), fontWeight: 700 }}>{url}</div>
        <div style={{ display: "flex", background: "#ffffff", color: BG, borderRadius: 16, padding: `${Math.round(14 * k)}px ${Math.round(22 * k)}px`, fontSize: Math.round(24 * k), fontWeight: 700, maxWidth: story ? width - 180 : Math.round(width * 0.42) }}>
          {cta}
        </div>
      </div>
    </div>
  );
}
