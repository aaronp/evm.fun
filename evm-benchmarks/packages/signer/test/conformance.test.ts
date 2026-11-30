import { conformance } from '../src/conformance'
import { memoryWallet } from '../src/memory'

conformance('memory', async () => memoryWallet())
conformance('memory (session)', async () => memoryWallet({ mode: 'session' }))
