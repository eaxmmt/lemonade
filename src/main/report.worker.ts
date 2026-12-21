import { parentPort, workerData } from 'node:worker_threads'
import { createReport } from './report.ts'

parentPort!.postMessage(createReport(workerData as number[]))
