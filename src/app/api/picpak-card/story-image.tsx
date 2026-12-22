import { ImageResponse } from "next/og";
import sharp from "sharp";
import { storyWords, type Story } from "@/lib/story";

const WIDTH = 400;
const HEIGHT = 300;

/**
 * A whole story in small type. Unlike the word card, the text is too small to
 * survive the panel's dithering of anti-aliased edges, so every pixel is snapped
 * to one of the panel's inks here; PicPak leaves such images as they are.
 */
export async function renderStory(story: Story): Promise<Uint8Array<ArrayBuffer>> {
  const image = new ImageResponse(
    (
      <div
        style={{
          width: WIDTH,
          height: HEIGHT,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          background: "#ffffff",
          color: "#000000",
          // The frame hides 11px left/right and 6px top/bottom
          padding: "8px 16px",
          fontSize: 14,
          lineHeight: 1.2,
        }}
      >
        <div style={{ display: "flex", fontSize: 18, marginBottom: 3, paddingLeft: 2 }}>{story.title}</div>
        {story.dutch.map((paragraph, i) => (
          <div key={i} style={{ display: "flex", flexWrap: "wrap", marginTop: 4 }}>
            {storyWords(paragraph).map((w, j) => (
              <span
                key={j}
                style={{ display: "flex", padding: "0 2px", ...(w.highlighted ? { background: "#ffff00" } : {}) }}
              >
                {w.text}
              </span>
            ))}
          </div>
        ))}
      </div>
    ),
    { width: WIDTH, height: HEIGHT }
  );

  const { data, info } = await sharp(Buffer.from(await image.arrayBuffer()))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += info.channels) {
    // Red is 255 in both white and yellow, so it measures the text alone. Judging
    // overall brightness made letters heavier on yellow and closed the dot of the i.
    const dark = data[i] < 140;
    const yellow = !dark && data[i + 2] < 128;
    data[i] = data[i + 1] = dark ? 0 : 255;
    data[i + 2] = dark || yellow ? 0 : 255;
  }
  const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
  return new Uint8Array(png);
}
