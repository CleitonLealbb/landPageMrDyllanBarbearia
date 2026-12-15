import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { runInNewContext } from "node:vm"
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { cn } from "@/lib/utils"
import ts from "typescript"
import { afterEach, describe, expect, it, vi } from "vitest"

// Execute the actual TSX with controlled hooks: no DOM/network dependency or
// additional production exports are needed to exercise subscriptions/loaders.
function load(file: string, mocks: Record<string, unknown> = {}, globals = {}, extra = "") {
  const filename = resolve(file)
  const localRequire = createRequire(filename)
  const source = ts.transpileModule(readFileSync(filename, "utf8") + extra, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText
  const loaded = { exports: {} as Record<string, unknown> }
  const fallback = new Proxy({}, { get: (_target, name) => String(name) })
  const requireModule = (name: string) => {
    if (name in mocks) return mocks[name]
    if (name.startsWith("@/") || name.startsWith("./") || name.startsWith("../") || name === "lucide-react") return fallback
    return localRequire(name)
  }
  runInNewContext(source, { module: loaded, exports: loaded.exports, require: requireModule, console, RegExp, ...globals }, { filename })
  return loaded.exports
}

function hookHarness() {
  const states: unknown[] = [], setters: ReturnType<typeof vi.fn>[] = []
  const effects: (() => void | (() => void))[] = []
  let index = 0
  return {
    states, setters, effects,
    render<T>(component: () => T) { index = 0; return component() },
    hooks: {
      useState(initial: unknown) {
        const slot = index++
        if (!(slot in states)) states[slot] = initial
        setters[slot] ??= vi.fn((value: unknown) => { states[slot] = value })
        return [states[slot], setters[slot]]
      },
      useEffect(effect: () => void | (() => void)) { effects.push(effect) },
      useCallback: (callback: unknown) => callback,
      useMemo: (callback: () => unknown) => callback(),
      useRef: () => ({ current: null }),
    },
  }
}

afterEach(() => { vi.useRealTimers() })

describe("external browser state retains server fallbacks and cleans subscriptions", () => {
  it("uses false on the server and the same 768px breakpoint on the client", () => {
    let width = 767, server = true
    const add = vi.fn(), remove = vi.fn()
    const media = { addEventListener: add, removeEventListener: remove }
    const window = { get innerWidth() { return width }, matchMedia: vi.fn(() => media) }
    let subscribe!: (callback: () => void) => () => void
    const react = { useSyncExternalStore: (sub: typeof subscribe, get: () => boolean, getServer: () => boolean) => { subscribe = sub; return server ? getServer() : get() } }
    const { useIsMobile } = load("src/hooks/use-mobile.tsx", { react }, { window }) as { useIsMobile: () => boolean }
    expect(useIsMobile()).toBe(false)
    server = false
    expect(useIsMobile()).toBe(true)
    width = 768
    expect(useIsMobile()).toBe(false)
    const callback = vi.fn(), cleanup = subscribe(callback)
    expect(window.matchMedia).toHaveBeenCalledWith("(max-width: 767px)")
    expect(add).toHaveBeenCalledWith("change", callback)
    cleanup()
    expect(remove).toHaveBeenCalledWith("change", callback)
  })

  it.each([null, "not-json", '{"name":42}', '{"name":"Stored","email":"stored@test.invalid","photoUrl":42}'])("keeps authenticated user for absent/invalid stored data: %s", stored => {
    const fallback = { name: "Authenticated", email: "auth@test.invalid", photoUrl: "/fallback.png" }
    const react = { useSyncExternalStore: (_sub: unknown, get: () => string | null) => get() }
    const { NavUser } = load("src/components/layout/nav-user.tsx", { react, "@/components/ui/sidebar": { useSidebar: () => ({ isMobile: false }), SidebarMenu: "section", SidebarMenuItem: "article", SidebarMenuButton: "button" } }, { localStorage: { getItem: () => stored } }) as { NavUser: (props: { user: typeof fallback }) => React.ReactElement }
    const html = renderToStaticMarkup(NavUser({ user: fallback }))
    expect(html).toContain("Authenticated")
    expect(html).toContain("auth@test.invalid")
  })

  it("reads valid storage, normalizes null photos, and removes its storage listener", () => {
    const add = vi.fn(), remove = vi.fn(), callback = vi.fn()
    let cleanup!: () => void
    const react = { useSyncExternalStore: (subscribe: (callback: () => void) => () => void, get: () => string) => { cleanup = subscribe(callback); return get() } }
    const extra = '\nexport { readStoredUser as probeRead };'
    const loaded = load("src/components/layout/nav-user.tsx", { react, "@/components/ui/sidebar": { useSidebar: () => ({ isMobile: false }), SidebarMenu: "section", SidebarMenuItem: "article", SidebarMenuButton: "button" } }, { window: { addEventListener: add, removeEventListener: remove }, localStorage: { getItem: () => '{"name":"Stored","email":"stored@test.invalid","photoUrl":null}' } }, extra) as { NavUser: (props: { user: { name: string; email: string; photoUrl: string } }) => React.ReactElement }
    expect(renderToStaticMarkup(loaded.NavUser({ user: { name: "Fallback", email: "fallback@test.invalid", photoUrl: "" } }))).toContain("Stored")
    expect(add).toHaveBeenCalledWith("storage", callback)
    cleanup()
    expect(remove).toHaveBeenCalledWith("storage", callback)
  })

  it("falls back on the server without reading browser storage and tolerates denied storage", () => {
    const storage = { getItem: vi.fn(() => { throw new Error("denied") }) }
    const extra = '\nexport { readStoredUser as probeRead };'
    const loaded = load("src/components/layout/nav-user.tsx", { react: { useSyncExternalStore: (_sub: unknown, _get: unknown, getServer: () => null) => getServer() }, "@/components/ui/sidebar": { useSidebar: () => ({ isMobile: false }), SidebarMenu: "section", SidebarMenuItem: "article", SidebarMenuButton: "button" } }, { localStorage: storage }, extra) as { probeRead: () => null; NavUser: (props: { user: { name: string; email: string; photoUrl: string } }) => React.ReactElement }
    expect(renderToStaticMarkup(loaded.NavUser({ user: { name: "Server fallback", email: "auth@test.invalid", photoUrl: "" } }))).toContain("Server fallback")
    expect(storage.getItem).not.toHaveBeenCalled()
    expect(loaded.probeRead()).toBeNull()
  })
})

describe("initial loading, delayed skeleton and reload failures", () => {
  it("delays the skeleton for 180ms and clears the timer on unmount", () => {
    vi.useFakeTimers()
    const harness = hookHarness()
    const window = { setTimeout, clearTimeout }
    const loaded = load("src/features/services/components/services-view.tsx", { react: harness.hooks }, { window }, '\nexport { DelayedServicesLoading as probeLoading };') as { probeLoading: () => React.ReactElement<{ visible: boolean }> }
    expect(harness.render(loaded.probeLoading).props.visible).toBe(false)
    const cleanup = harness.effects[0]()
    vi.advanceTimersByTime(179)
    expect(harness.states[0]).toBe(false)
    vi.advanceTimersByTime(1)
    expect(harness.render(loaded.probeLoading).props.visible).toBe(true)
    if (cleanup) cleanup()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([false, true])("loads the catalog asynchronously and preserves error/finally handling (failure=%s)", async failure => {
    const harness = hookHarness()
    let settle!: () => void
    const response = new Promise(resolvePromise => { settle = () => resolvePromise({ ok: !failure, json: async () => [] }) })
    const fetch = vi.fn(() => response)
    const loaded = load("src/features/services/components/services-view.tsx", { react: harness.hooks }, { fetch }) as { ServicesView: () => React.ReactElement }
    harness.render(loaded.ServicesView)
    harness.effects[0]()
    expect(fetch).toHaveBeenCalledTimes(4)
    expect(harness.setters.every(setter => setter.mock.calls.length === 0)).toBe(true)
    settle()
    await vi.waitFor(() => expect(harness.states[4]).toBe(false))
    expect(harness.states[5]).toBe(failure)
    if (!failure) expect(harness.states.slice(0, 4)).toEqual([[], [], [], []])
  })

  it("clears a pending skeleton timer before it can change state", () => {
    vi.useFakeTimers()
    const harness = hookHarness()
    const loaded = load("src/features/services/components/services-view.tsx", { react: harness.hooks }, { window: { setTimeout, clearTimeout } }, '\nexport { DelayedServicesLoading as probeLoading };') as { probeLoading: () => React.ReactElement }
    harness.render(loaded.probeLoading)
    const cleanup = harness.effects[0]()
    if (cleanup) cleanup()
    vi.advanceTimersByTime(1000)
    expect(harness.setters[0]).not.toHaveBeenCalled()
  })

  it.each([false, true])("loads marketing media without synchronous state updates (failure=%s)", async failure => {
    const harness = hookHarness(), error = vi.fn()
    let settle!: () => void
    const fetch = vi.fn(() => new Promise(resolvePromise => { settle = () => resolvePromise({ ok: !failure, json: async () => [{ id: "media" }] }) }))
    const loaded = load("src/components/views/marketing-views.tsx", { react: harness.hooks, "@dnd-kit/core": { useSensors: () => [], useSensor: () => null } }, { fetch, console: { error } }) as { MarketingView: () => React.ReactElement }
    harness.render(loaded.MarketingView)
    harness.effects[0]()
    expect(harness.setters.every(setter => setter.mock.calls.length === 0)).toBe(true)
    settle()
    await vi.waitFor(() => expect(harness.states[2]).toBe(false))
    expect(error).toHaveBeenCalledTimes(failure ? 1 : 0)
    if (!failure) expect(harness.states[0]).toEqual([{ id: "media" }])
  })
})

it("keeps SVG loader behavior and safely accepts non-object webpack rules", () => {
  const { default: config } = load("next.config.ts") as { default: { webpack: (config: { module: { rules: unknown[] } }) => { module: { rules: unknown[] } } } }
  const svg = { test: /\.svg$/, loader: "existing" }, other = { test: /\.png$/ }
  const result = config.webpack({ module: { rules: [svg, other, "...", null] } })
  expect(result.module.rules[0]).toMatchObject({ loader: "existing", exclude: /\.svg$/i })
  expect(result.module.rules.slice(1, 4)).toEqual([other, "...", null])
  expect(result.module.rules[4]).toEqual({ test: /\.svg$/i, type: "asset/resource" })
})

it("renders stable sidebar skeleton widths without randomness and preserves action props", () => {
  const loaded = load("src/components/ui/sidebar.tsx", {
    "@/lib/utils": { cn },
  }) as { SidebarMenuSkeleton: React.ComponentType; SidebarMenuAction: React.ComponentType<React.ComponentProps<"button">> }
  const random = vi.spyOn(Math, "random").mockImplementation(() => { throw new Error("render must be pure") })
  try {
    const render = () => renderToStaticMarkup(React.createElement(loaded.SidebarMenuSkeleton))
    const first = render()
    expect(first).toBe(render())
    const width = Number(first.match(/--skeleton-width:(\d+)%/)?.[1])
    expect(width).toBeGreaterThanOrEqual(50)
    expect(width).toBeLessThan(90)
    const action = renderToStaticMarkup(React.createElement(loaded.SidebarMenuAction, { className: "custom-action", "aria-label": "Open menu", disabled: true }))
    expect(action).toContain("custom-action")
    expect(action).toContain('aria-label="Open menu"')
    expect(action).toContain('disabled=""')
    expect(random).not.toHaveBeenCalled()
  } finally { random.mockRestore() }
})

it("keeps the logo URL, dimensions and eager, unoptimized image delivery", () => {
  const loaded = load("src/components/ui/logo.tsx") as { LogoMr: React.ComponentType }
  const html = renderToStaticMarkup(React.createElement(loaded.LogoMr))
  expect(html).toContain('src="/Logo-branco-sem-fundo-AI.png"')
  expect(html).toContain('width="48"')
  expect(html).toContain('height="40"')
  expect(html).toContain('loading="eager"')
  expect(html).not.toContain("/_next/image")
})
