import { allRows } from './stress'

for (const m of allRows()) self.postMessage(m)
self.close()
