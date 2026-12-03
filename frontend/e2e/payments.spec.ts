import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { spawn, spawnSync, type ChildProcess } from "node:child_process"
import net from "node:net"
import { mkdtempSync, openSync, closeSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { e2ePocketBaseListenAddress, e2ePocketBaseUrl } from "./test-endpoints"

const apiBase = e2ePocketBaseUrl
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const pbDir = join(repoRoot, "pocketbase")
const binary = join(pbDir, "pocketbase")
const migrationsDir = join(pbDir, "pb_migrations")
const hooksDir = join(pbDir, "pb_hooks")
const superuserEmail = "payments-e2e-superuser@example.test"
const superuserPassword = "Payments-E2E-Password-12!"

type SeedUser = { id: string; email: string; displayName: string; firstName: string; lastName: string; role: "GUEST" | "MEMBER" | "ADMIN"; active: true; verified: true; created: string; updated: string }
type Seed = {
  rootToken: string
  users: { guest: SeedUser; waitingGuest: SeedUser; member: SeedUser; admin: SeedUser }
  tokens: Record<"guest" | "waitingGuest" | "member" | "admin", string>
  events: { guest: { id: string; title: string }; waiting: { id: string; title: string }; historical: { id: string; title: string } }
  venueId: string
  waitingRegistrationId: string
  waitingFillerRegistrationId: string
  guestPaymentId?: string
  memberPaymentId?: string
  waitingPaymentId?: string
}

let dataDir = ""
let server: ChildProcess | undefined
let logFd: number | undefined
let seed: Seed
let smtpSink: net.Server | undefined
let previousMailSettings: Record<string, unknown> | undefined
const capturedMailRecipients: string[][] = []

async function api<T>(method: string, path: string, token?: string, body?: unknown): Promise<T> {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: { ...(token ? { Authorization: token } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`)
  return (text ? JSON.parse(text) : null) as T
}

async function waitForPocketBase() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`${apiBase}/api/health`)
      if (response.ok) return
    } catch {
      // Server is still starting.
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 100))
  }
  throw new Error("Payment E2E PocketBase did not become healthy")
}

function runPocketBase(args: string[]) {
  const result = spawnSync(binary, args, { cwd: pbDir, encoding: "utf8" })
  if (result.status !== 0) throw new Error(`${binary} ${args.join(" ")}\n${result.stdout}\n${result.stderr}`)
}

function userBody(email: string, role: SeedUser["role"], displayName: string) {
  return { email, password: superuserPassword, passwordConfirm: superuserPassword, displayName, firstName: displayName.split(" ")[0], lastName: displayName.split(" ").slice(1).join(" "), role, active: true, verified: true }
}

async function createEvent(token: string, venueId: string, title: string, capacity: number, when?: Date) {
  const start = when ?? new Date("2099-11-14T18:00:00.000Z")
  return api<{ id: string; title: string }>("POST", "/api/bvhub/admin/events", token, {
    title,
    description: "Isolated payment E2E fixture",
    venue: venueId,
    start: start.toISOString(),
    end: new Date(start.getTime() + 2 * 60 * 60 * 1000).toISOString(),
    abmeldefrist: new Date(start.getTime() - 60 * 1000).toISOString(),
    capacity,
    guestFeeCents: 380,
    published: true,
    status: "OPEN_TO_ALL",
  })
}

async function seedPocketBase(): Promise<Seed> {
  const auth = await api<{ token: string }>("POST", "/api/collections/_superusers/auth-with-password", undefined, { identity: superuserEmail, password: superuserPassword })
  const rootToken = auth.token
  const users = {
    guest: await api<SeedUser>("POST", "/api/collections/users/records", rootToken, userBody("payments-guest@example.test", "GUEST", "Payment Guest")),
    waitingGuest: await api<SeedUser>("POST", "/api/collections/users/records", rootToken, userBody("payments-waiting@example.test", "GUEST", "Waiting Guest")),
    member: await api<SeedUser>("POST", "/api/collections/users/records", rootToken, userBody("payments-member@example.test", "MEMBER", "Payment Member")),
    admin: await api<SeedUser>("POST", "/api/collections/users/records", rootToken, userBody("payments-admin@example.test", "ADMIN", "Payment Admin")),
  }
  const tokenFor = async (user: SeedUser) => (await api<{ token: string }>("POST", `/api/collections/users/impersonate/${user.id}`, rootToken, { duration: 3600 })).token
  const tokens = {
    guest: await tokenFor(users.guest),
    waitingGuest: await tokenFor(users.waitingGuest),
    member: await tokenFor(users.member),
    admin: await tokenFor(users.admin),
  }
  const venue = await api<{ id: string }>("POST", "/api/bvhub/admin/venues", tokens.admin, { name: "Payment E2E Hall", address: "Teststrasse 1, 91052 Erlangen", description: "", checkoutRegion: "ER" })
  const events = {
    guest: await createEvent(tokens.admin, venue.id, "Guest Fee Training", 10),
    waiting: await createEvent(tokens.admin, venue.id, "Waiting List Training", 1),
    historical: await api<{ id: string; title: string }>("POST", "/api/bvhub/admin/events", tokens.admin, {
      title: "Historic payment event",
      description: "An event outside the recent payment window",
      venue: venue.id,
      start: "2020-01-01T18:00:00.000Z",
      end: "2020-01-01T20:00:00.000Z",
      abmeldefrist: "2019-12-31T18:00:00.000Z",
      capacity: 10,
      guestFeeCents: 380,
      published: true,
      status: "COMPLETED",
    }),
  }
  const historicalRegistration = await api<{ id: string }>("POST", "/api/collections/event_registrations/records", rootToken, {
    event: events.historical.id,
    user: users.guest.id,
    status: "REGISTERED",
    registeredAt: "2019-12-01T12:00:00.000Z",
    checkoutRegion: "ER",
    termsVersion: "PAYMENTS-E2E-HISTORICAL",
    termsAcceptedAt: "2019-12-01T12:00:00.000Z",
  })
  const historicalPaymentId = "historypay00001"
  await api("POST", "/api/collections/payments/records", rootToken, {
    id: historicalPaymentId,
    registration: historicalRegistration.id,
    event: events.historical.id,
    user: users.guest.id,
    roleSnapshot: "GUEST",
    paymentRequired: true,
    amountCents: 380,
    status: "UNPAID",
    purpose: `BVHUB-EVT-${events.historical.id}-PAY-${historicalPaymentId}`,
    active: true,
  })
  await api("PATCH", "/api/bvhub/admin/payment-settings", tokens.admin, { recipientName: "Badminton Verein Erlangen", iban: "DE89370400440532013000", bic: "COBADEFFXXX" })
  const waitingFiller = await api<{ id: string }>("POST", `/api/bvhub/events/${events.waiting.id}/registrations`, tokens.member, { checkoutRegion: "ER", termsVersion: "ER-v1" })
  const waitingRegistration = await api<{ id: string; status: string }>("POST", `/api/bvhub/events/${events.waiting.id}/registrations`, tokens.waitingGuest, { checkoutRegion: "ER", termsVersion: "ER-v1" })
  expect(waitingRegistration.status).toBe("WAITING")
  return { rootToken, users, tokens, events, venueId: venue.id, waitingRegistrationId: waitingRegistration.id, waitingFillerRegistrationId: waitingFiller.id }
}

async function sessionPage(browser: Browser, user: SeedUser, token: string, viewport?: { width: number; height: number }) {
  const context = await browser.newContext({ viewport })
  await context.addInitScript(({ record, sessionToken }) => {
    window.sessionStorage.setItem("pb_auth", JSON.stringify({ token: sessionToken, record }))
    window.sessionStorage.setItem("bvhub.locale", "en")
  }, { record: user, sessionToken: token })
  return { context, page: await context.newPage() }
}

async function paymentByRegistration(registrationId: string) {
  const result = await api<{ items: Array<{ id: string; status: string; active: boolean; purpose: string }> }>("GET", `/api/collections/payments/records?filter=${encodeURIComponent(`registration = "${registrationId}"`)}`, seed.rootToken)
  return result.items[0]
}

async function noHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth }))
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport)
}

test.describe.serial("payments with isolated PocketBase", () => {
  test.beforeAll(async () => {
    dataDir = mkdtempSync(join(tmpdir(), "bvhub-payment-e2e-"))
    runPocketBase(["migrate", "up", `--dir=${dataDir}`, `--migrationsDir=${migrationsDir}`, `--hooksDir=${hooksDir}`])
    runPocketBase(["superuser", "create", superuserEmail, superuserPassword, `--dir=${dataDir}`])
    logFd = openSync(join(dataDir, "server.log"), "a")
    server = spawn(binary, ["serve", `--http=${e2ePocketBaseListenAddress}`, `--dir=${dataDir}`, `--migrationsDir=${migrationsDir}`, `--hooksDir=${hooksDir}`], { cwd: pbDir, stdio: ["ignore", logFd, logFd] })
    await waitForPocketBase()
    seed = await seedPocketBase()
  })

  test.afterAll(async () => {
    if (previousMailSettings && seed) await api("PATCH", "/api/settings", seed.rootToken, previousMailSettings)
    if (smtpSink) await new Promise<void>((resolvePromise) => smtpSink?.close(() => resolvePromise()))
    if (server && server.exitCode === null) {
      server.kill("SIGTERM")
      await new Promise<void>((resolvePromise) => server?.once("exit", () => resolvePromise()))
    }
    if (logFd !== undefined) closeSync(logFd)
    if (dataDir.startsWith(join(tmpdir(), "bvhub-payment-e2e-"))) rmSync(dataDir, { recursive: true, force: true })
  })

  test("guest registers and receives local EPC QR and payment details", async ({ browser }) => {
    const { context, page } = await sessionPage(browser, seed.users.guest, seed.tokens.guest)
    await page.goto(`/events/${seed.events.guest.id}`)
    await page.getByRole("link", { name: "Register", exact: true }).click()
    await page.getByRole("button", { name: "I have read and agree" }).click()
    await expect(page.getByText("Registration successful.")).toBeVisible()
    const registration = await api<{ id: string }>("GET", `/api/bvhub/events/${seed.events.guest.id}/registration`, seed.tokens.guest)
    const createdPayment = await paymentByRegistration(registration.id)
    seed.guestPaymentId = createdPayment.id
    expect(createdPayment.purpose).toBe(`EVT-${seed.events.guest.id}-PAY-${seed.users.guest.displayName}`)

    await page.goto("/dashboard")
    await page.getByRole("button", { name: /Payments$/ }).first().click()
    const paymentRow = page.getByRole("row").filter({ hasText: seed.events.guest.title })
    await expect(paymentRow).toBeVisible()
    await expect(paymentRow.getByText("Unpaid", { exact: true })).toBeVisible()
    await paymentRow.getByRole("link", { name: `Payment details: ${seed.events.guest.title}` }).click()
    await expect(page).toHaveURL(`/payments/${createdPayment.id}`)
    await expect(page.getByTestId("epc-payment-qr").locator("svg")).toBeVisible()
    await expect(page.getByTestId("epc-payment-qr")).toHaveAttribute("data-epc-payload", expect.stringContaining(createdPayment.purpose))
    await expect(page.locator("dd").getByText("€3.80", { exact: true })).toBeVisible()
    await expect(page.locator("dd").getByText("Badminton Verein Erlangen", { exact: true })).toBeVisible()
    await expect(page.locator("dd").getByText("DE89 3704 0044 0532 0130 00", { exact: true })).toBeVisible()
    await expect(page.locator('a[target="_blank"][rel="noopener noreferrer"]')).toHaveCount(0)
    const downloadPromise = page.waitForEvent("download")
    await page.getByTestId("download-payment-qr").click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe(`bvhub-payment-${createdPayment.id}.png`)
    const pngPath = await download.path()
    expect(pngPath).toBeTruthy()
    const png = readFileSync(pngPath as string)
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    expect(png.readUInt32BE(16)).toBeGreaterThan(224)
    expect(png.readUInt32BE(20)).toBeGreaterThan(224)
    await context.close()
  })

  test("member payment is paid with zero fee and exposes no payment action", async ({ browser }) => {
    const registration = await api<{ id: string }>("POST", `/api/bvhub/events/${seed.events.guest.id}/registrations`, seed.tokens.member, { checkoutRegion: "ER", termsVersion: "ER-v1" })
    const createdPayment = await paymentByRegistration(registration.id)
    seed.memberPaymentId = createdPayment.id
    const { context, page } = await sessionPage(browser, seed.users.member, seed.tokens.member)
    await page.goto(`/payments/${createdPayment.id}`)
    await expect(page.getByText("Paid", { exact: true }).first()).toBeVisible()
    await expect(page.getByText("You are a member. No payment is required for this event.")).toBeVisible()
    await expect(page.locator("dd").getByText("€0.00", { exact: true })).toBeVisible()
    await expect(page.getByTestId("epc-payment-qr")).toHaveCount(0)
    await expect(page.getByTestId("download-payment-qr")).toHaveCount(0)
    await context.close()
  })

  test("admin table toggles payment and the guest detail updates through realtime", async ({ browser }) => {
    const guestSession = await sessionPage(browser, seed.users.guest, seed.tokens.guest)
    const adminSession = await sessionPage(browser, seed.users.admin, seed.tokens.admin)
    await guestSession.page.goto(`/payments/${seed.guestPaymentId}`)
    await expect(guestSession.page.getByText("Unpaid", { exact: true }).first()).toBeVisible()
    await adminSession.page.goto("/admin/payments")
    const eventCard = adminSession.page.getByTestId(`payment-event-${seed.events.guest.id}`)
    await eventCard.getByRole("button").first().click()
    const row = eventCard.getByRole("row").filter({ hasText: "Payment Guest" })
    await expect(row).toBeVisible()
    const statusSwitch = row.getByRole("switch", { name: "Change payment status" })
    const unpaidTrackColor = await statusSwitch.evaluate((element) => getComputedStyle(element).backgroundColor)
    expect(unpaidTrackColor).not.toBe("rgb(255, 255, 255)")
    expect(unpaidTrackColor).not.toBe("rgb(226, 232, 240)")
    await statusSwitch.click()
    await expect.poll(() => statusSwitch.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe(unpaidTrackColor)
    const paidTrackColor = await statusSwitch.evaluate((element) => getComputedStyle(element).backgroundColor)
    expect(paidTrackColor).not.toBe(unpaidTrackColor)
    expect(paidTrackColor).not.toBe("rgb(255, 255, 255)")
    await expect(row.getByText("Paid", { exact: true })).toBeVisible()
    await expect(guestSession.page.getByText("Paid", { exact: true }).first()).toBeVisible({ timeout: 10_000 })
    await expect(guestSession.page.getByTestId("epc-payment-qr")).toHaveCount(0)
    await expect(guestSession.page.getByTestId("download-payment-qr")).toHaveCount(0)
    await guestSession.context.close()
    await adminSession.context.close()
  })

  test("admin payment summaries reveal historical events only after Show all", async ({ browser }) => {
    const { context, page } = await sessionPage(browser, seed.users.admin, seed.tokens.admin)
    await page.goto("/admin/payments")
    await expect(page.getByText(seed.events.historical.title, { exact: true })).toHaveCount(0)
    await page.getByRole("button", { name: "Show all" }).click()
    await expect(page.getByTestId(`payment-event-${seed.events.historical.id}`)).toBeVisible()
    await context.close()
  })

  test("waiting payment appears after atomic promotion without reloading", async ({ browser }) => {
    expect(await paymentByRegistration(seed.waitingRegistrationId)).toBeUndefined()
    const waitingSession = await sessionPage(browser, seed.users.waitingGuest, seed.tokens.waitingGuest)
    await waitingSession.page.goto("/dashboard")
    await waitingSession.page.getByRole("button", { name: /Payments$/ }).first().click()
    await expect(waitingSession.page.getByText(seed.events.waiting.title, { exact: true })).toHaveCount(0)
    await api("DELETE", `/api/bvhub/admin/events/${seed.events.waiting.id}/participants/${seed.users.member.id}`, seed.tokens.admin)
    const promoted = await expect.poll(() => paymentByRegistration(seed.waitingRegistrationId)).not.toBeUndefined()
    void promoted
    seed.waitingPaymentId = (await paymentByRegistration(seed.waitingRegistrationId)).id
    await expect(waitingSession.page.getByRole("row").filter({ hasText: seed.events.waiting.title })).toBeVisible({ timeout: 10_000 })
    await waitingSession.context.close()
  })

  test("another user's registration and waitlist appear without a page reload", async ({ browser }) => {
    const event = await createEvent(seed.tokens.admin, seed.venueId, "Live capacity and waitlist", 1)
    const watcher = await sessionPage(browser, seed.users.waitingGuest, seed.tokens.waitingGuest)
    await watcher.page.goto(`/events/${event.id}`)
    await expect(watcher.page.getByText("0/1 participants", { exact: true })).toBeVisible()

    await api("POST", `/api/bvhub/events/${event.id}/registrations`, seed.tokens.member, { checkoutRegion: "ER", termsVersion: "ER-v1" })
    const waiting = await api<{ status: string }>("POST", `/api/bvhub/events/${event.id}/registrations`, seed.tokens.guest, { checkoutRegion: "ER", termsVersion: "ER-v1" })
    expect(waiting.status).toBe("WAITING")
    await expect(watcher.page.getByText("1/1 participants", { exact: true })).toBeVisible({ timeout: 25_000 })
    await expect(watcher.page.getByText(seed.users.guest.displayName, { exact: true })).toBeVisible({ timeout: 25_000 })
    await watcher.context.close()
  })

  test("user and admin payment views remain usable at mobile width", async ({ browser }) => {
    const userSession = await sessionPage(browser, seed.users.waitingGuest, seed.tokens.waitingGuest, { width: 320, height: 844 })
    await userSession.page.goto("/dashboard")
    await userSession.page.getByRole("button", { name: "Open navigation menu" }).click()
    await userSession.page.getByRole("dialog").getByRole("button", { name: /Payments/ }).click()
    await expect(userSession.page.getByRole("heading", { name: seed.events.waiting.title, exact: true })).toBeVisible()
    await noHorizontalOverflow(userSession.page)
    await userSession.page.getByRole("link", { name: "Payment details" }).click()
    await expect(userSession.page.getByTestId("epc-payment-qr").locator("svg")).toBeVisible()
    await noHorizontalOverflow(userSession.page)

    const adminSession = await sessionPage(browser, seed.users.admin, seed.tokens.admin, { width: 375, height: 844 })
    await adminSession.page.goto("/admin/payments")
    await expect(adminSession.page.getByText("Payment settings", { exact: true })).toBeVisible()
    await adminSession.page.getByTestId(`payment-event-${seed.events.waiting.id}`).getByRole("button").first().click()
    await expect(adminSession.page.getByTestId(`admin-payment-${seed.waitingPaymentId}`).first()).toBeVisible()
    await noHorizontalOverflow(adminSession.page)
    await userSession.context.close()
    await adminSession.context.close()
  })

  test("admin payment page scrolls at desktop and mobile widths", async ({ browser }) => {
    const directSession = await sessionPage(browser, seed.users.admin, seed.tokens.admin, { width: 1280, height: 720 })
    await directSession.page.goto("/admin/payments")
    const directMain = directSession.page.locator("main").filter({ hasText: "Payment settings" }).first()
    await expect(directMain).toBeVisible()
    await directSession.page.getByTestId(`payment-event-${seed.events.guest.id}`).getByRole("button").first().click()
    await expect(directSession.page.locator(`[data-testid="admin-payment-${seed.guestPaymentId}"]:visible`)).toBeVisible()
    const directMetrics = await directMain.evaluate((element) => ({
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
      overflowY: getComputedStyle(element).overflowY,
    }))
    expect(directMetrics.overflowY).toBe("auto")
    expect(directMetrics.scrollHeight).toBeGreaterThan(directMetrics.clientHeight)
    const directBox = await directMain.boundingBox()
    expect(directBox).not.toBeNull()
    await directSession.page.mouse.move((directBox?.x ?? 0) + 32, (directBox?.y ?? 0) + 32)
    await directSession.page.mouse.wheel(0, 1000)
    await expect.poll(() => directMain.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
    await directSession.context.close()

    const mobileSession = await sessionPage(browser, seed.users.admin, seed.tokens.admin, { width: 375, height: 844 })
    await mobileSession.page.goto("/admin/payments")
    const mobileMain = mobileSession.page.locator("main").filter({ hasText: "Payment settings" }).first()
    await expect(mobileMain).toBeVisible()
    await mobileSession.page.getByTestId(`payment-event-${seed.events.guest.id}`).getByRole("button").first().click()
    await expect(mobileSession.page.locator(`[data-testid="admin-payment-${seed.guestPaymentId}"]:visible`)).toBeVisible()
    const mobileMetrics = await mobileMain.evaluate((element) => ({
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
      overflowY: getComputedStyle(element).overflowY,
    }))
    expect(mobileMetrics.overflowY).toBe("auto")
    expect(mobileMetrics.scrollHeight).toBeGreaterThan(mobileMetrics.clientHeight)
    const mobileBox = await mobileMain.boundingBox()
    expect(mobileBox).not.toBeNull()
    await mobileSession.page.mouse.move((mobileBox?.x ?? 0) + 20, (mobileBox?.y ?? 0) + 20)
    await mobileSession.page.mouse.wheel(0, 1000)
    await expect.poll(() => mobileMain.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
    await mobileSession.context.close()
  })

  test("cancelled payment link stops showing transfer actions while open", async ({ browser }) => {
    test.setTimeout(60_000)
    const event = await createEvent(seed.tokens.admin, seed.venueId, "Cancelled live payment", 4)
    const registration = await api<{ id: string }>("POST", `/api/bvhub/events/${event.id}/registrations`, seed.tokens.guest, { checkoutRegion: "ER", termsVersion: "ER-v1" })
    const payment = await paymentByRegistration(registration.id)
    const userSession = await sessionPage(browser, seed.users.guest, seed.tokens.guest)
    await userSession.page.goto(`/payments/${payment.id}`)
    await expect(userSession.page.getByTestId("epc-payment-qr")).toBeVisible()
    await api("DELETE", `/api/bvhub/admin/events/${event.id}/participants/${seed.users.guest.id}`, seed.tokens.admin)
    await expect(userSession.page.getByTestId("epc-payment-qr")).toHaveCount(0, { timeout: 25_000 })
    await expect(userSession.page.getByTestId("download-payment-qr")).toHaveCount(0)
    await userSession.context.close()
  })

  test("admin confirms a guest upgrade and the old payment link shows a member waiver", async ({ browser }) => {
    test.setTimeout(90_000)
    const guest = await api<SeedUser>("POST", "/api/collections/users/records", seed.rootToken, userBody("upgrade-browser@example.test", "GUEST", "Upgrade Browser"))
    const guestToken = (await api<{ token: string }>("POST", `/api/collections/users/impersonate/${guest.id}`, seed.rootToken, { duration: 3600 })).token
    const event = await createEvent(seed.tokens.admin, seed.venueId, "Upgrade browser training", 10, new Date(Date.now() + 10 * 60 * 1000))
    const registration = await api<{ id: string }>("POST", `/api/bvhub/events/${event.id}/registrations`, guestToken, { checkoutRegion: "ER", termsVersion: "ER-v1" })
    const original = await paymentByRegistration(registration.id)
    const guestSession = await sessionPage(browser, guest, guestToken)
    await guestSession.page.goto(`/payments/${original.id}`)
    await expect(guestSession.page.getByTestId("epc-payment-qr")).toBeVisible()
    await guestSession.context.close()

    const adminSession = await sessionPage(browser, seed.users.admin, seed.tokens.admin, { width: 375, height: 844 })
    await adminSession.page.goto("/admin/members")
    await adminSession.page.locator("button:visible").filter({ hasText: "Upgrade Browser" }).first().click()
    await adminSession.page.locator("#member-role").selectOption("MEMBER")
    await adminSession.page.getByRole("button", { name: "Save role" }).click()
    const confirmation = adminSession.page.getByRole("alertdialog", { name: "Confirm member upgrade" })
    await expect(confirmation).toContainText("Upgrade browser training")
    await expect(confirmation).toContainText("€3.80")
    await confirmation.getByRole("button", { name: "Cancel" }).click()
    expect((await paymentByRegistration(registration.id)).status).toBe("UNPAID")
    await adminSession.page.getByRole("button", { name: "Save role" }).click()
    const finalConfirmation = adminSession.page.getByRole("alertdialog", { name: "Confirm member upgrade" })
    await finalConfirmation.getByRole("button", { name: "Confirm upgrade" }).click()
    await expect(adminSession.page.getByText("Role saved.")).toBeVisible()
    const adjusted = await api<{ id: string; amountCents: number; paymentRequired: boolean; status: string; settlementReason: string }>("GET", `/api/collections/payments/records/${original.id}`, seed.rootToken)
    expect(adjusted).toMatchObject({ id: original.id, amountCents: 0, paymentRequired: false, status: "PAID", settlementReason: "MEMBER_WAIVER" })
    const member = await api<SeedUser>("GET", `/api/collections/users/records/${guest.id}`, seed.rootToken)
    const renewedToken = (await api<{ token: string }>("POST", `/api/collections/users/impersonate/${guest.id}`, seed.rootToken, { duration: 3600 })).token
    const memberSession = await sessionPage(browser, member, renewedToken)
    await memberSession.page.goto(`/payments/${original.id}`)
    await expect(memberSession.page.getByText("€0.00", { exact: true })).toBeVisible()
    await expect(memberSession.page.getByTestId("epc-payment-qr")).toHaveCount(0)
    await expect(memberSession.page.getByTestId("download-payment-qr")).toHaveCount(0)
    await memberSession.context.close()
    await adminSession.context.close()
  })

  test("admin Blacklist save exits a real waiting list and blocks new registration", async ({ browser }) => {
    const target = await api<SeedUser>("POST", "/api/collections/users/records", seed.rootToken, userBody("blacklist-browser@example.test", "GUEST", "Blacklist Browser"))
    const targetToken = (await api<{ token: string }>("POST", `/api/collections/users/impersonate/${target.id}`, seed.rootToken, { duration: 3600 })).token
    const waitingEvent = await createEvent(seed.tokens.admin, seed.venueId, "Blacklist browser waitlist", 1)
    const availableEvent = await createEvent(seed.tokens.admin, seed.venueId, "Blacklist browser registration", 2)
    await api("POST", `/api/bvhub/events/${waitingEvent.id}/registrations`, seed.tokens.member, { checkoutRegion: "ER", termsVersion: "ER-v1" })
    const waiting = await api<{ id: string; status: string }>("POST", `/api/bvhub/events/${waitingEvent.id}/registrations`, targetToken, { checkoutRegion: "ER", termsVersion: "ER-v1" })
    expect(waiting.status).toBe("WAITING")

    smtpSink = net.createServer((socket) => {
      socket.setEncoding("utf8")
      let buffer = ""
      let inData = false
      let recipients: string[] = []
      socket.write("220 bvhub-e2e.test ESMTP\r\n")
      socket.on("data", (chunk) => {
        buffer += chunk
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ""
        for (const line of lines) {
          if (inData) {
            if (line === ".") {
              capturedMailRecipients.push(recipients)
              recipients = []
              inData = false
              socket.write("250 2.0.0 Accepted\r\n")
            }
            continue
          }
          const command = line.toUpperCase()
          if (command.startsWith("RCPT TO:")) recipients.push(line.slice(8).replace(/[<>]/g, "").trim().toLowerCase())
          if (command.startsWith("DATA")) { inData = true; socket.write("354 End data with <CRLF>.<CRLF>\r\n") }
          else if (command.startsWith("EHLO") || command.startsWith("HELO")) socket.write("250-bvhub-e2e.test\r\n250 OK\r\n")
          else if (command.startsWith("QUIT")) socket.write("221 2.0.0 Bye\r\n")
          else socket.write("250 2.0.0 OK\r\n")
        }
      })
    })
    await new Promise<void>((resolvePromise) => smtpSink?.listen(0, "127.0.0.1", resolvePromise))
    previousMailSettings = await api<Record<string, unknown>>("GET", "/api/settings", seed.rootToken)
    await api("PATCH", "/api/settings", seed.rootToken, {
      ...previousMailSettings,
      smtp: { ...(previousMailSettings.smtp as object), enabled: true, host: "127.0.0.1", port: (smtpSink.address() as net.AddressInfo).port, username: "", password: "", authMethod: "", tls: false, localName: "bvhub-e2e.test" },
      meta: { ...(previousMailSettings.meta as object), senderName: "bvHub Test", senderAddress: "test@example.test" },
    })

    const adminSession = await sessionPage(browser, seed.users.admin, seed.tokens.admin, { width: 375, height: 844 })
    await adminSession.page.goto("/admin/members")
    await adminSession.page.locator("button:visible").filter({ hasText: "Blacklist Browser" }).first().click()
    await adminSession.page.getByRole("checkbox", { name: "Blacklist" }).check()
    const saveRequest = adminSession.page.waitForRequest((request) => request.method() === "PUT" && request.url().endsWith(`/api/bvhub/admin/users/${target.id}/groups`))
    await adminSession.page.getByRole("button", { name: "Save groups" }).click()
    const saveBody = (await saveRequest).postDataJSON()
    expect(saveBody.groups).toEqual([expect.any(String)])
    expect(saveBody.expectedGroups).toEqual([])
    expect(saveBody.idempotencyKey).toMatch(/^[a-zA-Z0-9_-]{16,80}$/)
    await expect(adminSession.page.getByText("Groups saved.")).toBeVisible()
    await expect.poll(() => capturedMailRecipients.length).toBe(1)
    expect(capturedMailRecipients[0].sort()).toEqual(["blacklist-browser@example.test", "vorstand@bv-erlangen2025.de"])
    const stored = await api<{ status: string; cancellationReason: string }>("GET", `/api/collections/event_registrations/records/${waiting.id}`, seed.rootToken)
    expect(stored).toMatchObject({ status: "CANCELLED", cancellationReason: "BLACKLIST" })

    const targetSession = await sessionPage(browser, target, targetToken)
    await targetSession.page.goto(`/events/${availableEvent.id}`)
    await expect(targetSession.page.getByText("New event registrations are blocked for this account.")).toBeVisible()
    await expect(targetSession.page.getByRole("link", { name: "Register", exact: true })).toHaveCount(0)
    await expect(api("POST", `/api/bvhub/events/${availableEvent.id}/registrations`, targetToken, { checkoutRegion: "ER", termsVersion: "ER-v1" })).rejects.toThrow(/USER_BLACKLISTED/)

    await adminSession.page.getByRole("checkbox", { name: "Blacklist" }).uncheck()
    await adminSession.page.getByRole("button", { name: "Save groups" }).click()
    await expect(adminSession.page.getByText("Groups saved.")).toBeVisible()
    const restored = await api<{ id: string; status: string }>("POST", `/api/bvhub/events/${availableEvent.id}/registrations`, targetToken, { checkoutRegion: "ER", termsVersion: "ER-v1" })
    expect(restored.status).toBe("REGISTERED")
    expect((await api<{ status: string }>("GET", `/api/collections/event_registrations/records/${waiting.id}`, seed.rootToken)).status).toBe("CANCELLED")
    await targetSession.context.close()
    await adminSession.context.close()
  })
})
