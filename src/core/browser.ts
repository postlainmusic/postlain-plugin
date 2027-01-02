// Browser globals referenced exclusively inside Puppeteer page.evaluate callbacks.
declare const document: any;
declare const window: any;
declare const CSSStyleRule: any;

export type BrowserEnv = {
  MYBROWSER?: unknown;
};

export type BrowserViewportPreset = "desktop" | "mobile";

export type ViewportDimensions = {
  width: number;
  height: number;
  deviceScaleFactor: number;
  isMobile: boolean;
};

export const VIEWPORT_PRESETS: Record<BrowserViewportPreset, ViewportDimensions> = {
  desktop: { width: 1440, height: 900, deviceScaleFactor: 1, isMobile: false },
  mobile: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true }
};

export const BROWSER_LIMITS = {
  maxConsoleErrors: 50,
  maxPageErrors: 25,
  maxFailedRequests: 50,
  maxHtmlBytes: 64_000,
  maxTextLength: 500,
  maxCheckpoints: 4,
  maxTimelineMs: 8_000,
  maxAnimations: 50,
  maxOverlays: 25,
  maxCssVars: 80,
  maxFonts: 20,
  maxColors: 24,
  maxLayoutNodes: 24,
  defaultTimeoutMs: 15_000,
  maxRuntimeTimeoutMs: 20_000,
  maxMotionTimeoutMs: 25_000,
  maxDesignTimeoutMs: 20_000,
  jpegQualityMotion: 65,
  jpegQualityDesign: 70
} as const;

export type BrowserWaitUntil = "domcontentloaded" | "load" | "networkidle2";
export type MotionMode = "timeline" | "scroll";
export type DesignScreenshotMode = "viewport" | "fullPage";

export type InspectRuntimeInput = {
  url: string;
  viewport?: BrowserViewportPreset;
  waitUntil?: BrowserWaitUntil;
  includeHtml?: boolean;
  timeoutMs?: number;
};

export type AuditMotionInput = {
  url: string;
  viewport?: BrowserViewportPreset;
  mode?: MotionMode;
  checkpoints?: number[];
  timeoutMs?: number;
};

export type ExtractDesignInput = {
  url: string;
  viewport?: BrowserViewportPreset;
  includeScreenshot?: boolean;
  screenshotMode?: DesignScreenshotMode;
  timeoutMs?: number;
};

export type UnavailableResult = {
  ok: false;
  status: "unavailable" | "blocked" | "error";
  error: string;
  url?: string;
};

export type RuntimeInspectionResult = {
  ok: true;
  untrustedData: true;
  url: string;
  finalUrl: string;
  status: number | null;
  title: string;
  viewport: ViewportDimensions;
  documentMetrics: {
    scrollWidth: number;
    scrollHeight: number;
    overflowX: boolean;
  };
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: Array<{ url: string; method: string; reason: string }>;
  html?: string;
  htmlTruncated?: boolean;
};

export type MotionCheckpointResult = {
  checkpoint: number;
  unit: "ms" | "%";
  animations: Array<{
    name: string;
    playState: string;
    duration: number | string | null;
    delay: number;
    target: string;
  }>;
  overlays: Array<{
    tag: string;
    selector: string;
    position: string;
    zIndex: string;
    opacity: string;
    visibility: string;
    coveragePct: number;
  }>;
  screenshotBase64?: string;
  screenshotMimeType?: "image/jpeg";
};

export type MotionAuditResult = {
  ok: true;
  untrustedData: true;
  url: string;
  finalUrl: string;
  viewport: ViewportDimensions;
  mode: MotionMode;
  checkpoints: MotionCheckpointResult[];
};

export type DesignExtractionResult = {
  ok: true;
  untrustedData: true;
  url: string;
  finalUrl: string;
  title: string;
  viewport: ViewportDimensions;
  cssVariables: Record<string, string>;
  fonts: string[];
  typography: Array<{
    tag: string;
    fontFamily: string;
    fontSize: string;
    fontWeight: string;
    lineHeight: string;
    letterSpacing: string;
  }>;
  palette: {
    backgrounds: string[];
    textColors: string[];
  };
  surfaces: {
    borderRadii: string[];
    backdropFilters: string[];
    boxShadows: string[];
  };
  layoutContainers: Array<{
    selector: string;
    display: string;
    gap: string;
    padding: string;
    gridTemplateColumns: string;
  }>;
  screenshotBase64?: string;
  screenshotMimeType?: "image/jpeg";
};

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.goog",
  "169.254.169.254",
  "0.0.0.0"
]);

function isPrivateOrLoopbackIpv4(hostname: string): boolean {
  const parts = hostname.split(".");
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateOrLoopbackIpv6(hostname: string): boolean {
  const normalized = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!normalized.includes(":")) return false;
  if (normalized === "::1" || normalized === "::") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  if (normalized.startsWith("fe80:")) return true;
  if (normalized.startsWith("::ffff:")) {
    const mapped = normalized.slice(7);
    if (isPrivateOrLoopbackIpv4(mapped)) return true;
  }
  return false;
}

export function validateBrowserUrl(rawUrl: string): { ok: true; url: string } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: "Invalid URL format." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "Only https:// URLs are permitted." };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: "URLs with embedded credentials are not permitted." };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || BLOCKED_HOSTNAMES.has(host) || host.endsWith(".local") || host.endsWith(".internal")) {
    return { ok: false, reason: "Target host is blocked by network policy." };
  }

  if (isPrivateOrLoopbackIpv4(host) || isPrivateOrLoopbackIpv6(host)) {
    return { ok: false, reason: "Private, loopback, or link-local IP addresses are not permitted." };
  }

  return { ok: true, url: parsed.toString() };
}

export function truncateText(value: string, maxLength: number = BROWSER_LIMITS.maxTextLength): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength)}…`;
}

export function clampHtml(html: string, maxBytes: number = BROWSER_LIMITS.maxHtmlBytes): { html: string; truncated: boolean } {
  if (html.length <= maxBytes) return { html, truncated: false };
  return { html: html.slice(0, maxBytes), truncated: true };
}

export function normalizeCheckpoints(mode: MotionMode, raw?: number[]): number[] {
  const defaults = mode === "timeline" ? [0, 600, 1500, 3000] : [0, 33, 66, 100];
  const source = raw && raw.length > 0 ? raw : defaults;
  const maxVal = mode === "timeline" ? BROWSER_LIMITS.maxTimelineMs : 100;
  const normalized = source
    .filter((n) => typeof n === "number" && Number.isFinite(n))
    .map((n) => Math.max(0, Math.min(maxVal, Math.round(n))))
    .slice(0, BROWSER_LIMITS.maxCheckpoints);

  const uniqueSorted = [...new Set(normalized)].sort((a, b) => a - b);
  return uniqueSorted.length > 0 ? uniqueSorted : defaults;
}

export function clampTimeoutMs(value: number | undefined, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return BROWSER_LIMITS.defaultTimeoutMs;
  return Math.max(1_000, Math.min(max, Math.round(value)));
}

export function redactBrowserError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return truncateText(raw.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]"), 300);
}

function unavailableBindingResult(): UnavailableResult {
  return {
    ok: false,
    status: "unavailable",
    error: "Cloudflare Browser Rendering binding (MYBROWSER) is not configured in this deployment."
  };
}

type PuppeteerLikeModule = {
  launch: (binding: unknown) => Promise<{
    newPage: () => Promise<any>;
    close: () => Promise<void>;
  }>;
};

async function runWithBrowser<T>(
  env: BrowserEnv,
  rawUrl: string,
  timeoutMs: number,
  fn: (page: any, validatedUrl: string) => Promise<T>
): Promise<T | UnavailableResult> {
  const check = validateBrowserUrl(rawUrl);
  if (!check.ok) {
    return { ok: false, status: "blocked", error: check.reason, url: rawUrl };
  }
  if (!env.MYBROWSER) {
    return unavailableBindingResult();
  }

  let browser: { newPage: () => Promise<any>; close: () => Promise<void> } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Browser operation timed out after ${timeoutMs}ms.`)), timeoutMs);
  });

  try {
    const mod = (await import("@cloudflare/puppeteer")) as unknown as { default?: PuppeteerLikeModule } & PuppeteerLikeModule;
    const puppeteer = mod.default ?? mod;
    browser = await puppeteer.launch(env.MYBROWSER);
    const page = await browser.newPage();
    page.setDefaultNavigationTimeout(timeoutMs);
    page.setDefaultTimeout(timeoutMs);
    return await Promise.race([fn(page, check.url), timeoutPromise]);
  } catch (err) {
    return { ok: false, status: "error", error: redactBrowserError(err), url: check.url };
  } finally {
    if (timer) clearTimeout(timer);
    if (browser) {
      try {
        await browser.close();
      } catch {
        // Ignore close errors to preserve original result/error.
      }
    }
  }
}

export async function inspectPageRuntime(
  env: BrowserEnv,
  input: InspectRuntimeInput
): Promise<RuntimeInspectionResult | UnavailableResult> {
  const viewport = VIEWPORT_PRESETS[input.viewport ?? "desktop"];
  const timeoutMs = clampTimeoutMs(input.timeoutMs, BROWSER_LIMITS.maxRuntimeTimeoutMs);
  const waitUntil = input.waitUntil ?? "networkidle2";

  return runWithBrowser(env, input.url, timeoutMs, async (page, validatedUrl) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedRequests: Array<{ url: string; method: string; reason: string }> = [];

    page.on("console", (msg: any) => {
      if (msg.type?.() === "error" && consoleErrors.length < BROWSER_LIMITS.maxConsoleErrors) {
        consoleErrors.push(truncateText(String(msg.text?.() ?? "")));
      }
    });
    page.on("pageerror", (err: unknown) => {
      if (pageErrors.length < BROWSER_LIMITS.maxPageErrors) {
        pageErrors.push(redactBrowserError(err));
      }
    });
    page.on("requestfailed", (req: any) => {
      if (failedRequests.length < BROWSER_LIMITS.maxFailedRequests) {
        failedRequests.push({
          url: truncateText(String(req.url?.() ?? ""), 300),
          method: String(req.method?.() ?? "GET"),
          reason: truncateText(String(req.failure?.()?.errorText ?? "failed"), 150)
        });
      }
    });

    await page.setViewport(viewport);
    const response = await page.goto(validatedUrl, { waitUntil, timeout: timeoutMs });
    const finalUrl = String(page.url());
    const finalCheck = validateBrowserUrl(finalUrl);
    if (!finalCheck.ok) {
      return { ok: false, status: "blocked" as const, error: `Redirect blocked: ${finalCheck.reason}`, url: finalUrl };
    }

    const meta = (await page.evaluate(() => ({
      title: document.title || "",
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      innerWidth: window.innerWidth
    }))) as { title: string; scrollWidth: number; scrollHeight: number; innerWidth: number };

    const result: RuntimeInspectionResult = {
      ok: true,
      untrustedData: true,
      url: validatedUrl,
      finalUrl,
      status: response ? response.status() : null,
      title: truncateText(meta.title, 200),
      viewport,
      documentMetrics: {
        scrollWidth: meta.scrollWidth,
        scrollHeight: meta.scrollHeight,
        overflowX: meta.scrollWidth > meta.innerWidth
      },
      consoleErrors,
      pageErrors,
      failedRequests
    };

    if (input.includeHtml) {
      const rawHtml = String(await page.content());
      const bounded = clampHtml(rawHtml);
      result.html = bounded.html;
      result.htmlTruncated = bounded.truncated;
    }

    return result;
  });
}

export async function auditPageMotion(
  env: BrowserEnv,
  input: AuditMotionInput
): Promise<MotionAuditResult | UnavailableResult> {
  const viewport = VIEWPORT_PRESETS[input.viewport ?? "desktop"];
  const mode: MotionMode = input.mode ?? "timeline";
  const checkpoints = normalizeCheckpoints(mode, input.checkpoints);
  const timeoutMs = clampTimeoutMs(input.timeoutMs, BROWSER_LIMITS.maxMotionTimeoutMs);

  return runWithBrowser(env, input.url, timeoutMs, async (page, validatedUrl) => {
    await page.setViewport(viewport);
    await page.goto(validatedUrl, { waitUntil: "domcontentloaded", timeout: timeoutMs });

    const finalUrl = String(page.url());
    const finalCheck = validateBrowserUrl(finalUrl);
    if (!finalCheck.ok) {
      return { ok: false, status: "blocked" as const, error: `Redirect blocked: ${finalCheck.reason}`, url: finalUrl };
    }

    const captured: MotionCheckpointResult[] = [];
    let elapsedMs = 0;

    for (const point of checkpoints) {
      if (mode === "timeline") {
        const waitMs = Math.max(0, point - elapsedMs);
        if (waitMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          elapsedMs = point;
        }
      } else {
        await page.evaluate((pct: number) => {
          const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
          window.scrollTo(0, Math.round((maxScroll * pct) / 100));
        }, point);
        await new Promise((resolve) => setTimeout(resolve, 250));
      }

      const snapshot = (await page.evaluate(
        (limits: { maxAnimations: number; maxOverlays: number }) => {
          const selectorOf = (el: any): string => {
            if (!el) return "";
            const id = el.id ? `#${el.id}` : "";
            const cls =
              typeof el.className === "string" && el.className.trim()
                ? `.${el.className.trim().split(/\s+/).slice(0, 2).join(".")}`
                : "";
            return `${el.tagName.toLowerCase()}${id}${cls}`.slice(0, 80);
          };

          const anims = typeof document.getAnimations === "function" ? document.getAnimations() : [];
          const animations = anims.slice(0, limits.maxAnimations).map((anim: any) => {
            const timing = anim.effect?.getTiming?.() ?? {};
            const target = anim.effect?.target ?? null;
            return {
              name: String(anim.animationName || anim.id || anim.constructor?.name || "animation").slice(0, 80),
              playState: String(anim.playState || "unknown"),
              duration: timing.duration ?? null,
              delay: Number(timing.delay ?? 0),
              target: selectorOf(target)
            };
          });

          const vpArea = Math.max(1, window.innerWidth * window.innerHeight);
          const overlays: Array<{
            tag: string;
            selector: string;
            position: string;
            zIndex: string;
            opacity: string;
            visibility: string;
            coveragePct: number;
          }> = [];

          for (const el of Array.from(document.querySelectorAll("*")) as any[]) {
            if (overlays.length >= limits.maxOverlays) break;
            const style = window.getComputedStyle(el);
            if (style.position !== "fixed" && style.position !== "sticky") continue;
            if (style.display === "none" || style.visibility === "hidden") continue;
            const rect = el.getBoundingClientRect();
            const area = Math.max(0, rect.width) * Math.max(0, rect.height);
            const coveragePct = Math.min(100, Math.round((area / vpArea) * 100));
            if (coveragePct < 20) continue;
            overlays.push({
              tag: el.tagName.toLowerCase(),
              selector: selectorOf(el),
              position: style.position,
              zIndex: style.zIndex,
              opacity: style.opacity,
              visibility: style.visibility,
              coveragePct
            });
          }

          return { animations, overlays };
        },
        { maxAnimations: BROWSER_LIMITS.maxAnimations, maxOverlays: BROWSER_LIMITS.maxOverlays }
      )) as {
        animations: MotionCheckpointResult["animations"];
        overlays: MotionCheckpointResult["overlays"];
      };

      const shot = (await page.screenshot({
        type: "jpeg",
        quality: BROWSER_LIMITS.jpegQualityMotion,
        encoding: "base64",
        fullPage: false
      })) as string;

      captured.push({
        checkpoint: point,
        unit: mode === "timeline" ? "ms" : "%",
        animations: snapshot.animations,
        overlays: snapshot.overlays,
        screenshotBase64: shot,
        screenshotMimeType: "image/jpeg"
      });
    }

    return {
      ok: true,
      untrustedData: true,
      url: validatedUrl,
      finalUrl,
      viewport,
      mode,
      checkpoints: captured
    };
  });
}

export async function extractPageDesign(
  env: BrowserEnv,
  input: ExtractDesignInput
): Promise<DesignExtractionResult | UnavailableResult> {
  const viewport = VIEWPORT_PRESETS[input.viewport ?? "desktop"];
  const timeoutMs = clampTimeoutMs(input.timeoutMs, BROWSER_LIMITS.maxDesignTimeoutMs);
  const includeScreenshot = input.includeScreenshot ?? true;
  const screenshotMode: DesignScreenshotMode = input.screenshotMode ?? "viewport";

  return runWithBrowser(env, input.url, timeoutMs, async (page, validatedUrl) => {
    await page.setViewport(viewport);
    await page.goto(validatedUrl, { waitUntil: "networkidle2", timeout: timeoutMs });

    const finalUrl = String(page.url());
    const finalCheck = validateBrowserUrl(finalUrl);
    if (!finalCheck.ok) {
      return { ok: false, status: "blocked" as const, error: `Redirect blocked: ${finalCheck.reason}`, url: finalUrl };
    }

    const tokens = (await page.evaluate(
      (limits: { maxCssVars: number; maxFonts: number; maxColors: number; maxLayoutNodes: number }) => {
        const cssVariables: Record<string, string> = {};
        let varCount = 0;
        for (const sheet of Array.from(document.styleSheets) as any[]) {
          let rules: any;
          try {
            rules = sheet.cssRules;
          } catch {
            continue; // Cross-origin stylesheet
          }
          if (!rules) continue;
          for (const rule of Array.from(rules) as any[]) {
            if (!(rule instanceof CSSStyleRule) || rule.selectorText !== ":root") continue;
            for (const prop of Array.from(rule.style) as string[]) {
              if (!prop.startsWith("--") || varCount >= limits.maxCssVars) continue;
              cssVariables[prop] = rule.style.getPropertyValue(prop).trim().slice(0, 120);
              varCount++;
            }
          }
        }

        const fontSet = new Set<string>();
        const bgSet = new Set<string>();
        const textSet = new Set<string>();
        const radiusSet = new Set<string>();
        const backdropSet = new Set<string>();
        const shadowSet = new Set<string>();
        const layoutContainers: Array<{
          selector: string;
          display: string;
          gap: string;
          padding: string;
          gridTemplateColumns: string;
        }> = [];

        const selectorOf = (el: any): string => {
          const id = el.id ? `#${el.id}` : "";
          const cls =
            typeof el.className === "string" && el.className.trim()
              ? `.${el.className.trim().split(/\s+/).slice(0, 2).join(".")}`
              : "";
          return `${el.tagName.toLowerCase()}${id}${cls}`.slice(0, 80);
        };

        const sampleElements = Array.from(document.querySelectorAll("body, main, header, nav, footer, section, article, div, h1, h2, h3, p, a, button")).slice(0, 250);
        for (const el of sampleElements) {
          const style = window.getComputedStyle(el);
          if (style.fontFamily && fontSet.size < limits.maxFonts) fontSet.add(style.fontFamily.slice(0, 120));
          if (style.backgroundColor && style.backgroundColor !== "rgba(0, 0, 0, 0)" && bgSet.size < limits.maxColors) {
            bgSet.add(style.backgroundColor);
          }
          if (style.color && textSet.size < limits.maxColors) textSet.add(style.color);
          if (style.borderRadius && style.borderRadius !== "0px" && radiusSet.size < 16) radiusSet.add(style.borderRadius);
          if (style.backdropFilter && style.backdropFilter !== "none" && backdropSet.size < 12) backdropSet.add(style.backdropFilter);
          if (style.boxShadow && style.boxShadow !== "none" && shadowSet.size < 12) shadowSet.add(style.boxShadow.slice(0, 120));
          if ((style.display === "grid" || style.display === "flex") && layoutContainers.length < limits.maxLayoutNodes) {
            layoutContainers.push({
              selector: selectorOf(el),
              display: style.display,
              gap: style.gap,
              padding: style.padding,
              gridTemplateColumns: style.display === "grid" ? style.gridTemplateColumns.slice(0, 120) : ""
            });
          }
        }

        const typography = ["h1", "h2", "h3", "body", "nav", "button"]
          .map((tag) => {
            const el = document.querySelector(tag);
            if (!el) return null;
            const style = window.getComputedStyle(el);
            return {
              tag,
              fontFamily: style.fontFamily.slice(0, 120),
              fontSize: style.fontSize,
              fontWeight: style.fontWeight,
              lineHeight: style.lineHeight,
              letterSpacing: style.letterSpacing
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

        return {
          title: document.title || "",
          cssVariables,
          fonts: Array.from(fontSet),
          typography,
          palette: {
            backgrounds: Array.from(bgSet),
            textColors: Array.from(textSet)
          },
          surfaces: {
            borderRadii: Array.from(radiusSet),
            backdropFilters: Array.from(backdropSet),
            boxShadows: Array.from(shadowSet)
          },
          layoutContainers
        };
      },
      {
        maxCssVars: BROWSER_LIMITS.maxCssVars,
        maxFonts: BROWSER_LIMITS.maxFonts,
        maxColors: BROWSER_LIMITS.maxColors,
        maxLayoutNodes: BROWSER_LIMITS.maxLayoutNodes
      }
    )) as Omit<DesignExtractionResult, "ok" | "untrustedData" | "url" | "finalUrl" | "viewport">;

    const result: DesignExtractionResult = {
      ok: true,
      untrustedData: true,
      url: validatedUrl,
      finalUrl,
      viewport,
      ...tokens
    };

    if (includeScreenshot) {
      result.screenshotBase64 = (await page.screenshot({
        type: "jpeg",
        quality: BROWSER_LIMITS.jpegQualityDesign,
        encoding: "base64",
        fullPage: screenshotMode === "fullPage"
      })) as string;
      result.screenshotMimeType = "image/jpeg";
    }

    return result;
  });
}
