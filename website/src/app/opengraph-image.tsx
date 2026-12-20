import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export const alt = "TSRM — Toyota Supra factory service manuals";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OGImage() {
  const [font, photo] = await Promise.all([
    readFile(path.join(process.cwd(), "node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-800-italic.woff")),
    sharp(path.join(process.cwd(), "public/workshop/mk4-hero.webp")).resize(1200).jpeg().toBuffer(),
  ]);
  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", background: "#08090b", color: "white", fontFamily: "Barlow" }}>
      <img width={1200} height={546} style={{ position: "absolute", bottom: 0 }} src={`data:image/jpeg;base64,${photo.toString("base64")}`} alt="" />
      <div style={{ display: "flex", position: "absolute", top: 0, width: 1200, height: 630, backgroundImage: "linear-gradient(180deg, #08090b 14%, transparent 38%)" }} />
      <div style={{ display: "flex", position: "absolute", left: 54, top: 24, fontSize: 112 }}>
        SUPRA <span style={{ color: "#ff3b33", marginLeft: 22 }}>MANUALS</span>
      </div>
      <span style={{ position: "absolute", right: 54, top: 72, fontSize: 36 }}>MK2 / MK3 / MK4</span>
    </div>,
    { ...size, fonts: [{ name: "Barlow", data: font }] }
  );
}
