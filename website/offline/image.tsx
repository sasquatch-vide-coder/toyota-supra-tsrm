import type { ComponentProps } from "react";

type ImageProps = ComponentProps<"img"> & {
  src: string; fill?: boolean; priority?: boolean; unoptimized?: boolean; quality?: number;
};

export default function Image({ src, fill, priority, quality, unoptimized, style, ...rest }: ImageProps) {
  const size = fill ? { position: "absolute" as const, inset: 0, width: "100%", height: "100%" } : {};
  return <img src={src.replace(/^\//, "")} style={{ ...size, ...style }} {...rest} />;
}
