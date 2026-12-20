import type { ComponentProps } from "react";

type LinkProps = ComponentProps<"a"> & { href: string; prefetch?: boolean };

export default function Link({ href, prefetch, ...rest }: LinkProps) {
  return <a href={`#${href}`} {...rest} />;
}
