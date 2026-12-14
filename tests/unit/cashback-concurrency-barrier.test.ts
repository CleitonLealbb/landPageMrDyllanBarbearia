import { afterEach, expect, it, vi } from "vitest"
import { createBarrier } from "../integration/cashback-concurrency-barrier"
afterEach(() => vi.useRealTimers())
it("neither independent intention proceeds before both reach the barrier", async () => {
  const barrier = createBarrier(2, 1000)
  const arrived: number[] = []
  const first = barrier.wait().then(() => arrived.push(1))
  await Promise.resolve()
  expect(arrived).toEqual([])
  const second = barrier.wait().then(() => arrived.push(2))
  await Promise.all([first, second])
  expect(arrived).toEqual([1, 2])
  barrier.dispose()
})
it("missing competitor times out rather than hanging a PostgreSQL transaction", async () => {
  vi.useFakeTimers()
  const barrier = createBarrier(2, 1000)
  const result = expect(barrier.wait()).rejects.toThrow("Concurrency barrier timeout")
  await vi.advanceTimersByTimeAsync(1000)
  await result
  barrier.dispose()
  expect(vi.getTimerCount()).toBe(0)
})
