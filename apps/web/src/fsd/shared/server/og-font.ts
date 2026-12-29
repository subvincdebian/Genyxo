export async function ogFont(text: string, weight: number): Promise<ArrayBuffer | null> {
  try {
    const css = await (
      await fetch(
        `https://fonts.googleapis.com/css2?family=Inter:wght@${weight}&text=${encodeURIComponent(text)}`,
        { signal: AbortSignal.timeout(4000) },
      )
    ).text();
    const url = /src: url\((.+?)\) format\('(?:opentype|truetype)'\)/.exec(css)?.[1];
    return url
      ? await (await fetch(url, { signal: AbortSignal.timeout(4000) })).arrayBuffer()
      : null;
  } catch {
    return null;
  }
}
