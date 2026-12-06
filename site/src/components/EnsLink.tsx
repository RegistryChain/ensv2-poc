/** "ENS" link with the ENS mark (paths from ENS's own app favicon, ensdomains/ens-app-v3), opening the name in the ENS app. */
const MARK = [
  'M93.805 53.477 58.547 111.491c-.277.455-.919.505-1.262.098-3.103-3.685-14.668-19.365-.359-33.655 13.058-13.041 29.689-22.339 35.853-25.552.699-.365 1.436.421 1.026 1.095Z',
  'M91.855 179.793c.704.492 1.571-.348 1.099-1.065-7.875-11.978-34.054-51.833-37.67-57.815-3.567-5.902-10.582-15.709-11.168-24.099-.058-.838-1.216-1.008-1.508-.22-.47 1.27-.97 2.786-1.436 4.518-5.887 21.865 2.662 45.068 21.227 58.063l29.456 20.618Z',
  'M96.698 178.761 131.956 120.746c.276-.454.92-.505 1.262-.098 3.104 3.685 14.668 19.365.359 33.656-13.057 13.04-29.688 22.338-35.852 25.551-.699.365-1.436-.421-1.027-1.094Z',
  'M98.687 52.437c-.704-.492-1.571.348-1.099 1.064 7.876 11.978 34.054 51.834 37.67 57.816 3.567 5.901 10.583 15.708 11.168 24.099.059.837 1.216 1.007 1.508.22.469-1.271.97-2.786 1.437-4.519 5.885-21.865-2.663-45.067-21.228-58.062L98.687 52.437Z',
]

export function EnsLink({ name, compact = false }: { name: string; compact?: boolean }) {
  return (
    <a
      aria-label={compact ? `Open ${name} in the ENS app` : undefined}
      className={compact ? 'ens-link ens-link-icon' : 'ens-link'}
      href={`https://app.ens.domains/${name}`}
      rel="noopener"
      target="_blank"
      title="Open in the ENS app"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="12" fill="#0080BC" />
        <g fill="#fff" transform="translate(4.6 3.6) scale(0.12)">
          {MARK.map((d) => (
            <path d={d} key={d} transform="translate(-34 -50)" />
          ))}
        </g>
      </svg>
      {!compact && 'Open in ENS'}
    </a>
  )
}
