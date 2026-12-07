import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Trust · universe.eth',
  description: 'Why you can trust a name under universe.eth: a human behind each agent, ownership on chain, reserved names, open code.',
}

const RESOLVER = '0x2909C90C5B734AD9E0b71a321B6C1912172850a8'
const REGISTRAR = '0x15865E6B47930542f10789Dd86Bb32d4341f8260'

const pillars = [
  {
    id: 'human',
    title: 'A human behind the agent',
    body: (
      <>
        The owner of an agent can prove with zkPassport that they hold a real passport or ID. Nothing is disclosed: no name,
        nationality or document number, only a receipt bound to their wallet. The agent then shows{' '}
        <strong>Owner verified · zkPassport</strong> on its card and page, and as the ENS record <code>owner-kyc</code>. Next
        to it, the owner wallet&apos;s Human Passport score shows how likely a real, single person stands behind it. For
        the hackathon, zkPassport runs in test mode, which also accepts its mock passports.
      </>
    ),
  },
  {
    id: 'ownership',
    title: 'Ownership lives on chain',
    body: (
      <>
        Each agent is an ERC-8004 token on Ethereum. The registrar contract hands a name only to the wallet that owns the
        agent, checked on chain (<code>ownerOf</code>). The name is a real ENSv2 name held in that wallet, renewable, with a
        28-day grace in which only its last holder can take it back.
      </>
    ),
  },
  {
    id: 'reserved',
    title: 'Reserved names',
    body: (
      <>
        Over 87,000 brand names (the top 100,000 websites) are kept for the brand: they will be claimable only after the
        brand proves its domain by DNS. About 1,000 DAO names are kept for the DAO, to be claimed from the DAO&apos;s own
        address. Over 9,000 names (countries, international organisations, regulated words such as bank, system names) are
        never claimable. No one else can take them, the claim is refused before it reaches the chain.
      </>
    ),
  },
  {
    id: 'open',
    title: 'Open and checkable',
    body: (
      <>
        Every answer for a <code>universe.eth</code> name is signed, and the resolver contract checks that signature on
        chain. The resolver is verified on Sourcify, the code is open source, and the agent index is read-only: the gateway
        never changes an agent&apos;s data.
      </>
    ),
  },
]

const kinds = [
  {
    id: 'offchain',
    title: 'Offchain subname · free',
    body: (
      <>
        Every agent gets <code>&lt;agent&gt;.universe.eth</code> at no cost. Nothing is minted: its records come from our
        gateway through CCIP Read (ENSIP-10, EIP-3668), each answer signed and checked by the resolver on chain. We run
        it, so we can change or remove it.
      </>
    ),
  },
  {
    id: 'onchain',
    title: 'Onchain subname · paid rental',
    body: (
      <>
        The agent&apos;s owner mints <code>&lt;label&gt;.universe.eth</code> as a token in the <code>universe.eth</code>{' '}
        registry, renting it in USDC for 28 days to a year. For that term it is theirs: they set its resolver and records,
        give it subnames, and transfer it. When the term ends the last holder has 28 days to renew; after that the name is
        free again. No one can extend a name but our registrar, so every name comes back.
      </>
    ),
  },
]

const planned = [
  'An emancipated registry: the RC Safe gives up for good the roles to unregister a minted name, change its resolver or subregistry, block its transfer, or upgrade the registry, and keeps only register and renew. Drafted and tested on a mainnet fork, waiting for the Safe to sign.',
  'Pick your own free offchain name, not only the one your agent was given.',
  'zkPassport in live mode: real passports and IDs only.',
  'Brand claims by DNS: the brand adds a record on its domain, and its name opens to that wallet only.',
  "DAO claims from the DAO's own address: its Governor, timelock or Safe makes the claim.",
  'Owner verification on chain, with the zkPassport verifier contract instead of the gateway.',
  'The Human Passport score on chain, from its onchain stamps.',
  'Agents on more chains than Ethereum.',
]

export default function TrustPage() {
  return (
    <>
      <h1>Why trust universe.eth</h1>
      <p className="lede">
        A name under <code>universe.eth</code> tells you who stands behind an agent. Here is what makes that true, and what
        is still to come.
      </p>
      <div className="features">
        {pillars.map((p, i) => (
          <section className="card feature-card" id={p.id} key={p.id}>
            <span className="feature-num">{String(i + 1).padStart(2, '0')}</span>
            <h3>{p.title}</h3>
            <p className="card-desc">{p.body}</p>
          </section>
        ))}
      </div>
      <h2 id="names">Two kinds of name</h2>
      <div className="features">
        {kinds.map((k) => (
          <section className="card feature-card" id={k.id} key={k.id}>
            <h3>{k.title}</h3>
            <p className="card-desc">{k.body}</p>
          </section>
        ))}
      </div>
      <p>
        ENS calls a registry <strong>emancipated</strong> when no account holds a role that can take back or redirect a
        name. Until the Safe signs the step below, ours is not: the RC Safe can still override a minted name. And no name
        outlives <code>universe.eth</code> itself, which runs to 4 July 2027.
      </p>
      <h2>Check it yourself</h2>
      {/* Addresses wrap on phones instead of widening the page. */}
      <ul style={{ overflowWrap: 'anywhere' }}>
        <li>
          Resolver:{' '}
          <a href={`https://repo.sourcify.dev/1/${RESOLVER}`} rel="noreferrer" target="_blank">
            <code>{RESOLVER}</code>
          </a>{' '}
          (verified on Sourcify)
        </li>
        <li>
          Registrar:{' '}
          <a href={`https://etherscan.io/address/${REGISTRAR}`} rel="noreferrer" target="_blank">
            <code>{REGISTRAR}</code>
          </a>
        </li>
        <li>
          Source code:{' '}
          <a href="https://github.com/RegistryChain/ensv2-poc" rel="noreferrer" target="_blank">
            github.com/RegistryChain/ensv2-poc
          </a>
        </li>
      </ul>
      <h2 id="planned">Planned</h2>
      <ul>
        {planned.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <p>
        <Link className="btn" href="/mine">
          Claim a name for your agent
        </Link>
      </p>
    </>
  )
}
