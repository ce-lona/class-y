import { ImageResponse } from "next/og";

// Vorschaubild für geteilte Links (WhatsApp, Slack, LinkedIn …) und Suchmaschinen.
export const alt = "class-y · Kurstracking für Gyms, Studios und Trainer:innen";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const PRIMARY = "#1F5F5C";
const BG = "#FAFAF9";

export default function OpengraphImage() {
  const dot = (d: number, bottom: number, left: number) => (
    <div
      style={{
        position: "absolute",
        width: d,
        height: d,
        bottom,
        left,
        borderRadius: d,
        background: PRIMARY,
      }}
    />
  );
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "0 96px",
          background: BG,
          color: "#1C1917",
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-end", gap: 18 }}>
          <div style={{ position: "relative", width: 64, height: 64, display: "flex" }}>
            {dot(14, 0, 0)}
            {dot(20, 18, 20)}
            {dot(27, 38, 42)}
          </div>
          <div style={{ fontSize: 76, fontWeight: 700, color: PRIMARY, letterSpacing: -2 }}>class-y</div>
        </div>
        <div style={{ marginTop: 44, fontSize: 64, fontWeight: 800, lineHeight: 1.1, maxWidth: 960 }}>
          Kurse tracken. Studios im Blick. Fertig.
        </div>
        <div style={{ marginTop: 28, fontSize: 32, color: "#57534E", maxWidth: 960 }}>
          Für Gyms, Studios und ihre Trainer:innen
        </div>
      </div>
    ),
    size,
  );
}
