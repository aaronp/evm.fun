import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ApprovePage } from './identity/ApprovePage'
import { AppProvider } from './state'

// `?approve`: a site's session popup, alone (no nav)
const approving = new URLSearchParams(location.search).has('approve')
createRoot(document.getElementById('root')!).render(<AppProvider>{approving ? <ApprovePage /> : <App />}</AppProvider>)
