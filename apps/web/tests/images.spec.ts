import { expect, test } from "@playwright/test";

for (const path of ["/", "/models", "/pricing", "/sign-in"])
  test(`every picture on ${path} loads without the image service`, async ({
    page,
  }) => {
    const failed: string[] = [];
    const resized: string[] = [];
    page.on("response", (response) => {
      const { pathname } = new URL(response.url());
      if (pathname === "/_next/image") resized.push(response.url());
      if (response.request().resourceType() === "image" && response.status() >= 400)
        failed.push(response.url());
    });
    await page.goto(path);
    await page.evaluate(async () => {
      for (let top = 0; top < document.body.scrollHeight; top += 700) {
        scrollTo(0, top);
        await new Promise((done) => setTimeout(done, 50));
      }
    });
    await page.waitForLoadState("load");
    expect(failed).toEqual([]);
    expect(resized).toEqual([]);
  });
