// A wallet for trying the sign page by hand, on a development registry: approves whatever it is asked.
//   npm run wallet -- '<invitation link>' [--decline]
import { registryUrls } from '@cognitive-proof/credo-cawg'

import { testWallet } from './test-wallet'

const url = process.argv.slice(2).find((a) => a.includes('_oob='))
if (!url) throw new Error("usage: npm run wallet -- '<invitation link>' [--decline]")
const wallet = await testWallet()
const signoff = await wallet.start(url)
console.log(signoff.request.purpose)
console.log(`asked by ${signoff.request.requesterDid}, as ${signoff.request.role.join(', ')}`)
for (const a of signoff.request.assertions) console.log(`  ${a.label}: ${a.content ? registryUrls(a.content).join(', ') : a.summary}`)
const outcome = process.argv.includes('--decline') ? await signoff.decline() : await signoff.approve((step) => console.log(`  … ${step}`))
console.log(outcome.status)
await wallet.close()
process.exit(0)
