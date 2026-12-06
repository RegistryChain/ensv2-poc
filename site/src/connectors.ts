/**
 * The ways to log in, each giving an EIP-1193 provider: every browser wallet the page finds (EIP-6963),
 * Coinbase Smart Wallet (passkey, works on any phone or browser without an extension) and, when a project ID is
 * set, WalletConnect (QR code for mobile wallets: MetaMask Mobile, Rainbow, Trust, Ledger Live...).
 * The SDKs load only when picked.
 */

export type Provider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>
  on?(event: string, listener: (...args: never[]) => void): void
  removeListener?(event: string, listener: (...args: never[]) => void): void
  disconnect?(): Promise<void> | void
}

export type Connector = {
  /** `injected:<rdns>`, `coinbase` or `walletconnect`; remembered to reconnect after a reload. */
  id: string
  name: string
  icon?: string
  hint: string
  /** The provider, without asking the user anything. */
  provider(): Promise<Provider>
}

const APP = { name: 'universe.eth', description: 'Agents on universe.eth', url: 'https://ensv2-poc.vercel.app' }

export const WALLETCONNECT_PROJECT_ID = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? ''

type Announced = { info: { rdns: string; name: string; icon: string }; provider: Provider }

/** Browser wallets announced over EIP-6963, plus `window.ethereum` when none announces itself. */
export function discoverInjected(onChange: (found: Connector[]) => void): () => void {
  if (typeof window === 'undefined') {
    return () => {}
  }
  const found = new Map<string, Connector>()
  const publish = () => onChange([...found.values()])
  const onAnnounce = (event: Event) => {
    const { info, provider } = (event as CustomEvent<Announced>).detail
    found.set(info.rdns, {
      id: `injected:${info.rdns}`,
      name: info.name,
      icon: info.icon,
      hint: 'Browser wallet',
      provider: async () => provider,
    })
    publish()
  }
  window.addEventListener('eip6963:announceProvider', onAnnounce)
  window.dispatchEvent(new Event('eip6963:requestProvider'))
  const legacy = (window as { ethereum?: Provider }).ethereum
  const timer = window.setTimeout(() => {
    if (!found.size && legacy) {
      found.set('injected', { id: 'injected:legacy', name: 'Browser wallet', hint: 'Installed extension', provider: async () => legacy })
      publish()
    }
  }, 300)
  return () => {
    window.removeEventListener('eip6963:announceProvider', onAnnounce)
    window.clearTimeout(timer)
  }
}

let coinbase: Provider | undefined
let walletConnect: Provider | undefined

export const coinbaseConnector: Connector = {
  id: 'coinbase',
  name: 'Coinbase Smart Wallet',
  hint: 'Passkey, no extension needed; or the Coinbase Wallet app',
  async provider() {
    if (!coinbase) {
      const { createCoinbaseWalletSDK } = await import('@coinbase/wallet-sdk')
      coinbase = createCoinbaseWalletSDK({
        appName: APP.name,
        appChainIds: [1],
        preference: { options: 'all' },
      }).getProvider() as unknown as Provider
    }
    return coinbase
  },
}

export const walletConnectConnector: Connector | null = WALLETCONNECT_PROJECT_ID
  ? {
      id: 'walletconnect',
      name: 'WalletConnect',
      hint: 'Scan a QR code with a mobile wallet',
      async provider() {
        if (!walletConnect) {
          const { EthereumProvider } = await import('@walletconnect/ethereum-provider')
          walletConnect = (await EthereumProvider.init({
            projectId: WALLETCONNECT_PROJECT_ID,
            chains: [1],
            showQrModal: true,
            metadata: { ...APP, icons: [] },
          })) as unknown as Provider
        }
        return walletConnect
      },
    }
  : null
