import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const alt = "Oblee — find the party you love";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// This route is prerendered at build time, so the supplied lockup is read from
// the project root then and inlined; the image is never recoloured or cropped.
const LOGO = `data:image/png;base64,${readFileSync(
  join(process.cwd(), "public/brand/oblee-logo.png"),
).toString("base64")}`;

/**
 * Social card built around the supplied logo. Event covers live in a private
 * bucket behind signed URLs that expire, so they cannot be reused here.
 */
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "72px",
          background: "linear-gradient(150deg, #3b1d9e 0%, #6a47f5 55%, #b026c9 100%)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "#ffffff",
            borderRadius: 40,
            padding: "40px 56px",
          }}
        >
          <img src={LOGO} width={660} height={330} style={{ objectFit: "contain" }} alt="" />
        </div>
        <div style={{ fontSize: 32, fontWeight: 600, color: "#ffffff", marginTop: 40, opacity: 0.9 }}>
          African event and party discovery
        </div>
      </div>
    ),
    size,
  );
}
