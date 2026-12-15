// Synchronizes reads inside independent transactions, before either can debit.
export function createBarrier(participants: number, timeoutMs: number) {
  let arrived = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no })
  return {
    async wait() {
      arrived++
      if (arrived === 1) timer = setTimeout(() => reject(new Error("Concurrency barrier timeout")), timeoutMs)
      if (arrived === participants) { clearTimeout(timer); resolve() }
      await promise
    },
    dispose() { clearTimeout(timer) },
  }
}
