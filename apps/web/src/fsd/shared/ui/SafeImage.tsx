import Image, { type ImageProps } from "next/image";

export type SafeImageProps = Omit<ImageProps, "alt" | "width" | "height"> & {
  alt?: string;
  width?: number | `${number}`;
  height?: number | `${number}`;
};

function shouldUnoptimize(
  src: ImageProps["src"],
  hasExplicitDimensions: boolean,
): boolean {
  if (typeof src !== "string") return false;
  const trimmed = src.trim();
  if (trimmed.startsWith("data:") || trimmed.startsWith("blob:")) return true;
  // Private, per-user files: the optimizer would fetch them without the session.
  if (/^\/(?:api|site-icon)\//.test(trimmed)) return true;
  const pathPart = trimmed.split(/[?#]/)[0]?.toLowerCase() ?? "";
  // The small local mark is served directly, like the other provider logos.
  if (pathPart.endsWith(".svg") || pathPart === "/images/leonardo-mark.png") return true;
  if (/^https?:\/\//i.test(trimmed))
    return !hasExplicitDimensions || !/^https:\/\/[\w-]+\.googleusercontent\.com\//i.test(trimmed);
  return false;
}

export function SafeImage({
  src,
  alt = "",
  width,
  height,
  fill,
  unoptimized,
  ...rest
}: SafeImageProps) {
  const hasExplicitDimensions = Boolean(
    fill || (width !== undefined && height !== undefined),
  );
  const resolvedUnoptimized =
    unoptimized ?? shouldUnoptimize(src, hasExplicitDimensions);

  if (fill) {
    return (
      <Image
        src={src}
        alt={alt}
        fill
        unoptimized={resolvedUnoptimized}
        {...rest}
      />
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      width={width ?? 64}
      height={height ?? 64}
      unoptimized={resolvedUnoptimized}
      {...rest}
    />
  );
}
