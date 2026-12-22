import { expect, test, type Page } from "@playwright/test";
import stations from "./fixtures/stations.json";

// A real CelesTrak "stations" snapshot stands in for the live catalogue;
// every other category is empty.
async function mockApi(page: Page): Promise<void> {
  await page.route("**/api/satellites?**", (route) => {
    const category = new URL(route.request().url()).searchParams.get("category");
    return route.fulfill({ json: category === "stations" ? stations : [] });
  });
  await page.route("**/api/flybys", (route) =>
    route.fulfill({ json: { generatedAt: Date.now(), flybys: [] } })
  );
}

const infoPanel = (page: Page) => page.getByRole("complementary", { name: /satellite details/i });

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test("loads, selects a satellite, scrubs time and restores a shared link", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.getByText("Space Stations")).toBeVisible();

  // Select the ISS through search
  await page.keyboard.press("/");
  await page.getByPlaceholder(/satellite name/i).fill("ISS (ZARYA)");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(infoPanel(page)).toContainText("ISS (ZARYA)");
  await expect(infoPanel(page)).toContainText(/Altitude/i);

  // Scrub two hours into the past
  const scrubber = page.getByRole("slider", { name: /scrub simulation time/i });
  await expect(scrubber).toHaveValue("0");
  await scrubber.fill("-120");
  await expect(page.getByText("2.0 h ago")).toBeVisible();

  // Share the view, then open the link fresh
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.getByText("✓ Link copied")).toBeVisible();
  const shared = page.url();
  expect(shared).toContain("sat=25544");
  expect(shared).toMatch(/[#&]t=\d{4}-\d{2}-\d{2}T/);
  expect(shared).toContain("cam=");

  await page.goto("about:blank");
  await page.goto(shared);
  await expect(infoPanel(page)).toContainText("ISS (ZARYA)");
  await expect(page.getByText(/\d\.\d h ago/)).toBeVisible();
});

test("shows what is above a chosen place", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Space Stations")).toBeVisible();
  await page.getByRole("button", { name: /or enter coordinates/i }).click();
  await page.getByLabel("Latitude in degrees").fill("52.52");
  await page.getByLabel("Longitude in degrees").fill("13.4");
  await page.getByRole("button", { name: "Set", exact: true }).click();
  await expect(page.getByText("52.52°N 13.40°E")).toBeVisible();
  await expect(page.getByText(/tracked objects above 10° right now/)).toBeVisible();
  await expect(page.getByText(/Rises in|Overhead now|None in the next 48 hours/)).toBeVisible();
});
