import type { AgendaClient, AgendaDatabase } from "./client"
import { sqlstate } from "./errors"

export async function retryTransient<T>(work: () => Promise<T>, enabled: () => boolean = () => true, pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  for (let attempt = 1; ; attempt++) {
    try { return await work() }
    catch (error) {
      if (!enabled() || attempt >= 3 || !["40001", "40P01"].includes(sqlstate(error) ?? "")) throw error
      await pause(attempt * 50)
    }
  }
}
export async function serializable<T>(client: AgendaClient, work: (tx: AgendaDatabase) => Promise<T>, pause?: (ms: number) => Promise<void>) {
  // A supplied TransactionClient belongs to its caller. Never retry or nest an
  // aborted transaction; the outer coordinator owns retries/rollback.
  if (!client.$transaction) return work(client)
  return retryTransient(() => client.$transaction!(tx => work(tx), { isolationLevel: "Serializable", maxWait: 5000, timeout: 30000 }), () => true, pause)
}
